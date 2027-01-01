use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    time::{Duration, SystemTime},
};

use futures_util::future::join_all;
use jiff::Timestamp;
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};
use stockisticated_engine::{
    Candle, Currency, Error, Feed, Freshness, Instrument, Point, PriceSource, Quote, Segment,
    SourceId, catalogue, history, minutes,
    sources::{
        Alpaca, AngelOne, Client, CoinGecko, CoinPaprika, MetalCharts, Published, Upstox,
        UpstoxOpen, http_client,
    },
};
use tokio::{sync::Mutex, time::Instant};

use crate::secrets;

const ONE_DAY: Duration = Duration::from_secs(86_400);
const RETRY: Duration = Duration::from_secs(30);
const FOUND: usize = 20;
const FOUND_MIXED: usize = 4;

#[derive(Clone, Serialize)]
pub struct Reading {
    pub quote: Option<Quote>,
    pub error: Option<&'static str>,
    pub freshness: Option<Freshness>,
}

#[derive(Deserialize)]
#[serde(tag = "source")]
pub enum Login {
    #[serde(rename = "upstox")]
    Upstox { key: SecretString },
    #[serde(rename = "coingecko")]
    CoinGecko { key: SecretString },
    #[serde(rename = "alpaca")]
    Alpaca { key: SecretString },
    #[serde(rename = "angel_one")]
    AngelOne {
        // Left out when they were remembered from an earlier login.
        api_key: Option<SecretString>,
        client_code: Option<SecretString>,
        pin: SecretString,
        totp: String,
    },
}

struct Source {
    feed: Feed,
    next: Instant,
}

type Latest = (Segment, Option<Quote>, Option<&'static str>);

/// Owns every price source, so all windows share one set of requests.
pub struct Hub {
    http: Client,
    cache: PathBuf,
    sources: Mutex<HashMap<SourceId, Source>>,
    readings: Mutex<HashMap<String, Latest>>,
    catalogue: Mutex<Vec<Instrument>>,
    followed: Mutex<Vec<Instrument>>,
}

pub fn key_of(instrument: &Instrument) -> Option<&str> {
    [
        SourceId::Upstox,
        SourceId::Alpaca,
        SourceId::CoinGecko,
        SourceId::CoinPaprika,
        SourceId::MetalCharts,
        SourceId::Frankfurter,
        SourceId::MfApi,
        SourceId::Treasury,
        SourceId::Ecb,
    ]
    .into_iter()
    .find_map(|id| instrument.id(id))
}

impl Hub {
    pub fn new(cache: PathBuf) -> Self {
        let hub = Self {
            http: http_client(),
            cache,
            sources: Mutex::default(),
            readings: Mutex::default(),
            catalogue: Mutex::default(),
            followed: Mutex::default(),
        };
        let mut sources = HashMap::new();
        let mut add = |source: Box<dyn PriceSource>| {
            sources.insert(source.id(), started(source));
        };
        add(Box::new(UpstoxOpen::new(hub.http.clone())));
        add(Box::new(CoinPaprika::new(hub.http.clone(), Currency::Inr)));
        for source in [
            Published::frankfurter,
            Published::mfapi,
            Published::treasury,
            Published::ecb,
        ] {
            add(Box::new(source(hub.http.clone())));
        }
        add(Box::new(MetalCharts::new(hub.http.clone())));
        if let Some(key) = secrets::read("upstox") {
            add(Box::new(Upstox::new(hub.http.clone(), key)));
        }
        if let Some(key) = secrets::read("alpaca") {
            add(Box::new(Alpaca::new(hub.http.clone(), key)));
        }
        if let Some(key) = secrets::read("coingecko") {
            add(Box::new(CoinGecko::new(
                hub.http.clone(),
                key,
                Currency::Inr,
            )));
        }
        if let (Some(key), Some(jwt)) = (
            secrets::read("angel_one_key"),
            secrets::read("angel_one_jwt"),
        ) {
            let http = hub.http.clone();
            add(Box::new(AngelOne::resume(http, AngelOne::BASE, key, jwt)));
        }
        Self {
            sources: Mutex::new(sources),
            ..hub
        }
    }

    pub async fn connected(&self) -> Vec<SourceId> {
        self.sources.lock().await.keys().copied().collect()
    }

    /// The Angel One client code, when only the PIN and today's code are missing.
    pub fn remembered(&self) -> Option<String> {
        secrets::read("angel_one_key")?;
        Some(
            secrets::read("angel_one_client")?
                .expose_secret()
                .to_owned(),
        )
    }

    pub async fn connect(&self, login: Login) -> Result<(), String> {
        let source: Box<dyn PriceSource> = match login {
            Login::Upstox { key } => {
                let source = Upstox::new(self.http.clone(), key.clone());
                match source.fetch(&["NSE_INDEX|Nifty 50"]).await {
                    Err(Error::LoginNeeded) => {
                        return Err("Upstox didn't accept this token.".into());
                    }
                    Err(e) => return Err(format!("Couldn't check the token: {e}.")),
                    Ok(_) => secrets::write("upstox", &key)?,
                }
                Box::new(source)
            }
            Login::Alpaca { key } => {
                let source = Alpaca::new(self.http.clone(), key.clone());
                match source.fetch(&["AAPL"]).await {
                    Err(Error::LoginNeeded) => {
                        return Err("Alpaca didn't accept these keys.".into());
                    }
                    Err(e) => return Err(format!("Couldn't check the keys: {e}.")),
                    Ok(_) => secrets::write("alpaca", &key)?,
                }
                Box::new(source)
            }
            Login::CoinGecko { key } => {
                secrets::write("coingecko", &key)?;
                Box::new(CoinGecko::new(self.http.clone(), key, Currency::Inr))
            }
            Login::AngelOne {
                api_key,
                client_code,
                pin,
                totp,
            } => {
                let known = |typed: Option<SecretString>, name| {
                    typed
                        .or_else(|| secrets::read(name))
                        .ok_or("Enter your API key and client code.")
                };
                let api_key = known(api_key, "angel_one_key")?;
                let client_code = known(client_code, "angel_one_client")?;
                let source = AngelOne::login(
                    self.http.clone(),
                    AngelOne::BASE,
                    api_key.clone(),
                    client_code.expose_secret(),
                    &pin,
                    &totp,
                )
                .await
                .map_err(|e| format!("Angel One didn't accept the login: {e}."))?;
                secrets::write("angel_one_key", &api_key)?;
                secrets::write("angel_one_client", &client_code)?;
                secrets::write("angel_one_jwt", source.jwt())?;
                Box::new(source)
            }
        };
        self.catalogue
            .lock()
            .await
            .retain(|i| i.segment != Segment::Crypto);
        self.sources
            .lock()
            .await
            .insert(source.id(), started(source));
        self.readings.lock().await.clear();
        Ok(())
    }

    pub async fn disconnect(&self, id: SourceId) -> Result<(), String> {
        match id {
            SourceId::Upstox => secrets::remove("upstox")?,
            SourceId::CoinGecko => secrets::remove("coingecko")?,
            SourceId::Alpaca => secrets::remove("alpaca")?,
            SourceId::AngelOne => {
                secrets::remove("angel_one_key")?;
                secrets::remove("angel_one_client")?;
                secrets::remove("angel_one_jwt")?;
            }
            _ => return Ok(()),
        }
        self.sources.lock().await.remove(&id);
        self.readings.lock().await.clear();
        Ok(())
    }

    /// Instruments an open page shows besides the watchlist.
    pub async fn follow(&self, instruments: Vec<Instrument>) {
        *self.followed.lock().await = instruments;
    }

    /// Asks each source that is due, plus any instrument that has no reading yet.
    pub async fn refresh(&self, watchlist: &[Instrument]) -> bool {
        let followed = self.followed.lock().await.clone();
        let mut seen = HashSet::new();
        let mut sources = self.sources.lock().await;
        let mut groups: HashMap<Option<SourceId>, Vec<Instrument>> = HashMap::new();
        for instrument in watchlist.iter().chain(&followed) {
            if key_of(instrument).is_some_and(|key| seen.insert(key)) {
                let id = pick(instrument, |id| sources.contains_key(&id));
                groups.entry(id).or_default().push(instrument.clone());
            }
        }
        let mut readings = self.readings.lock().await;
        for i in groups.remove(&None).into_iter().flatten() {
            if let Some(key) = key_of(&i) {
                let missing = (i.segment, None, Some("key_needed"));
                readings.entry(key.to_owned()).or_insert(missing);
            }
        }
        let known: HashSet<String> = readings.keys().cloned().collect();
        drop(readings);

        let reads = sources.iter_mut().filter_map(|(id, source)| {
            let mut members = groups.remove(&Some(*id))?;
            let now = Instant::now();
            if source.next > now {
                members.retain(|i| key_of(i).is_some_and(|key| !known.contains(key)));
            } else {
                source.next = now + id.poll_every();
            }
            (!members.is_empty()).then_some(async move {
                let fresh = source.feed.refresh(&members).await;
                let failed = |e: &Error| matches!(e, Error::Unreachable | Error::Failed(_));
                if fresh.iter().any(|r| r.error.as_ref().is_some_and(failed)) {
                    source.next = source.next.min(now + RETRY);
                }
                let ended = *id == SourceId::AngelOne
                    && fresh
                        .iter()
                        .any(|r| matches!(r.error, Some(Error::LoginNeeded)));
                let mut readings = self.readings.lock().await;
                for (instrument, reading) in members.iter().zip(fresh) {
                    if let Some(key) = key_of(instrument) {
                        let error = reading.error.as_ref().map(Error::code);
                        if ended {
                            readings.remove(key);
                        } else {
                            let latest = (instrument.segment, reading.quote, error);
                            readings.insert(key.to_owned(), latest);
                        }
                    }
                }
                ended
            })
        });
        let done = join_all(reads).await;
        // Its sessions end every night. The free source takes over until the next login.
        if done.contains(&true) {
            sources.remove(&SourceId::AngelOne);
            let _ = secrets::remove("angel_one_jwt");
        }
        !done.is_empty()
    }

    pub async fn readings(&self) -> HashMap<String, Reading> {
        let now = Timestamp::now();
        self.readings
            .lock()
            .await
            .iter()
            .map(|(key, (segment, quote, error))| {
                let freshness = quote.as_ref().map(|q| q.freshness(segment.market(), now));
                let reading = Reading {
                    quote: quote.clone(),
                    error: *error,
                    freshness,
                };
                (key.clone(), reading)
            })
            .collect()
    }

    pub async fn history(&self, instrument: &Instrument) -> Result<Vec<Candle>, &'static str> {
        let (coingecko, alpaca) = (secrets::read("coingecko"), secrets::read("alpaca"));
        history(
            &self.http,
            instrument,
            coingecko.as_ref(),
            alpaca.as_ref(),
            Currency::Inr,
        )
        .await
        .map_err(|e| e.code())
    }

    pub async fn minutes(&self, instrument: &Instrument) -> Result<Vec<Point>, &'static str> {
        let alpaca = secrets::read("alpaca");
        minutes(&self.http, instrument, alpaca.as_ref())
            .await
            .map_err(|e| e.code())
    }

    /// `segments` narrows the search. Without it every kind gets a few places.
    pub async fn search(
        &self,
        query: &str,
        segments: Option<&[Segment]>,
    ) -> Result<Vec<Instrument>, String> {
        let query = query.trim();
        let wants = |segment| segments.is_none_or(|list| list.contains(&segment));
        let coins = async {
            if !wants(Segment::Crypto) || secrets::read("coingecko").is_some() {
                return Vec::new();
            }
            let coins = CoinPaprika::new(self.http.clone(), Currency::Inr);
            coins.search(query).await.unwrap_or_default()
        };
        let (listed, coins) = tokio::join!(self.listed(query, segments), coins);
        let places = if segments.is_some() {
            FOUND
        } else {
            FOUND_MIXED
        };
        let others: Vec<_> = coins.into_iter().take(places).collect();
        match listed {
            Err(e) if others.is_empty() => Err(e),
            listed => Ok(listed
                .unwrap_or_default()
                .into_iter()
                .chain(others)
                .collect()),
        }
    }

    async fn listed(
        &self,
        query: &str,
        segments: Option<&[Segment]>,
    ) -> Result<Vec<Instrument>, String> {
        let mut list = self.catalogue.lock().await;
        if !list.iter().any(|i| i.segment == Segment::NseEquity) {
            type Parse = fn(&[u8]) -> Result<Vec<Instrument>, Error>;
            let lists: [(_, _, Parse); 6] = [
                (catalogue::NSE, "nse.json.gz", catalogue::parse),
                (catalogue::BSE, "bse.json.gz", catalogue::parse),
                (catalogue::MCX, "mcx.json.gz", catalogue::parse),
                (catalogue::FUNDS, "funds.json", catalogue::parse_funds),
                (catalogue::NASDAQ, "nasdaq.txt", catalogue::parse_us),
                (catalogue::NYSE, "nyse.txt", catalogue::parse_us),
            ];
            let read = lists.map(|(url, file, parse)| self.instruments(url, file, parse));
            for (at, result) in join_all(read).await.into_iter().enumerate() {
                match result {
                    Ok(found) => list.extend(found),
                    Err(e) if at < 2 => {
                        list.clear();
                        return Err(e.to_string());
                    }
                    // The other lists come back with the next start.
                    Err(_) => {}
                }
            }
        }
        if !list.iter().any(|i| i.segment == Segment::Crypto)
            && let Some(key) = secrets::read("coingecko")
        {
            let coins = CoinGecko::new(self.http.clone(), key, Currency::Inr);
            list.extend(coins.coins().await.unwrap_or_default());
        }
        Ok(find(&list, query, segments))
    }

    async fn instruments(
        &self,
        url: &str,
        file: &str,
        parse: fn(&[u8]) -> Result<Vec<Instrument>, Error>,
    ) -> Result<Vec<Instrument>, Error> {
        let path = self.cache.join(file);
        let age = fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| SystemTime::now().duration_since(t).ok());
        if age.is_none_or(|age| age > ONE_DAY) {
            match catalogue::download(&self.http, url).await {
                Ok(bytes) => {
                    let list = parse(&bytes)?;
                    let _ = fs::write(&path, bytes);
                    return Ok(list);
                }
                Err(e) if age.is_none() => return Err(e),
                Err(_) => {}
            }
        }
        parse(&fs::read(&path).map_err(|e| Error::Failed(e.to_string()))?)
    }
}

fn started(source: Box<dyn PriceSource>) -> Source {
    Source {
        feed: Feed::new(source),
        next: Instant::now(),
    }
}

fn pick(instrument: &Instrument, connected: impl Fn(SourceId) -> bool) -> Option<SourceId> {
    let foreign = instrument
        .id(SourceId::Upstox)
        .is_some_and(|id| id.starts_with("GLOBAL_"));
    [
        SourceId::Upstox,
        SourceId::AngelOne,
        SourceId::UpstoxOpen,
        SourceId::Alpaca,
        SourceId::CoinGecko,
        SourceId::CoinPaprika,
        SourceId::MetalCharts,
        SourceId::Frankfurter,
        SourceId::MfApi,
        SourceId::Treasury,
        SourceId::Ecb,
    ]
    .into_iter()
    .filter(|&id| !(foreign && id == SourceId::Upstox))
    .find(|&id| instrument.id(id).is_some() && connected(id))
}

/// Same order as the search in server/stockisticated/api.py.
fn find(list: &[Instrument], query: &str, segments: Option<&[Segment]>) -> Vec<Instrument> {
    let query = query.to_uppercase();
    if query.is_empty() {
        return Vec::new();
    }
    let words: Vec<_> = query.split_whitespace().collect();
    let mut hits: Vec<_> = list
        .iter()
        .filter(|i| segments.is_none_or(|list| list.contains(&i.segment)))
        .filter_map(|i| {
            let symbol = i.symbol.to_uppercase();
            let starts = symbol.starts_with(&query);
            let name = i.name.to_uppercase();
            if !starts && !words.iter().all(|word| name.contains(word)) {
                return None;
            }
            let class = match i.segment {
                Segment::Fund => 2,
                Segment::Bond => 3,
                _ if symbol.contains(" CE ") || symbol.contains(" PE ") => 4,
                _ if i.expiry.is_some() => 1,
                _ => 0,
            };
            let place = match i.segment {
                Segment::BseEquity | Segment::BseIndex => 1,
                Segment::UsEquity => 2,
                _ => 0,
            };
            Some((
                (
                    symbol != query,
                    class,
                    !starts,
                    place,
                    i.expiry,
                    !name.starts_with(&query),
                    !(name.contains("DIRECT") && name.contains("GROWTH")),
                    symbol.len(),
                ),
                i,
            ))
        })
        .collect();
    hits.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.symbol.cmp(&b.1.symbol)));
    hits.into_iter()
        .take(FOUND)
        .map(|(_, i)| i.clone())
        .collect()
}
