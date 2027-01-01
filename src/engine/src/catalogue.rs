use std::{collections::BTreeMap, io::BufReader};

use flate2::read::GzDecoder;
use jiff::Timestamp;
use reqwest::Client;
use serde::Deserialize;

use crate::{Error, Instrument, Segment, SourceId, market::india_time};

pub const NSE: &str = "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz";
pub const BSE: &str = "https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz";
pub const MCX: &str = "https://assets.upstox.com/market-quote/instruments/exchange/MCX.json.gz";
pub const NASDAQ: &str = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqlisted.txt";
pub const NYSE: &str = "https://www.nasdaqtrader.com/dynamic/SymDir/otherlisted.txt";
pub const FUNDS: &str = "https://api.mfapi.in/mf";

/// Upstox publishes these lists daily, without a login.
pub async fn download(http: &Client, url: &str) -> Result<Vec<u8>, Error> {
    let response = http.get(url).send().await?;
    if !response.status().is_success() {
        return Err(Error::Failed(response.status().to_string()));
    }
    Ok(response.bytes().await?.into())
}

pub fn parse(gzipped: &[u8]) -> Result<Vec<Instrument>, Error> {
    let rows: Vec<Row> = serde_json::from_reader(BufReader::new(GzDecoder::new(gzipped)))
        .map_err(|_| Error::Failed("unreadable instrument list".into()))?;
    Ok(rows.into_iter().filter_map(Row::into_instrument).collect())
}

/// Exchanges mark bonds by series: GS, SG and TB for government loans, GB for gold bonds,
/// N and Y or Z with another character for company bonds, F and G on the BSE.
fn is_bond(segment: Segment, series: &str) -> bool {
    match segment {
        Segment::NseEquity => {
            matches!(series, "GS" | "SG" | "TB" | "GB")
                || (series.len() == 2 && series.starts_with(['N', 'Y', 'Z']))
        }
        Segment::BseEquity => matches!(series, "F" | "G"),
        _ => false,
    }
}

/// Closed schemes have no ISIN any more.
pub fn parse_funds(body: &[u8]) -> Result<Vec<Instrument>, Error> {
    let schemes: Vec<Scheme> =
        serde_json::from_slice(body).map_err(|_| Error::Failed("unreadable fund list".into()))?;
    Ok(schemes
        .into_iter()
        .filter(|s| s.isin_growth.is_some() || s.isin_div_reinvestment.is_some())
        .map(|s| Instrument {
            segment: Segment::Fund,
            symbol: s
                .scheme_name
                .split('-')
                .next()
                .unwrap_or_default()
                .trim()
                .into(),
            name: s.scheme_name,
            isin: None,
            ids: BTreeMap::from([(SourceId::MfApi, s.scheme_code.to_string())]),
            expiry: None,
        })
        .collect())
}

/// Nasdaq's daily lists: its own shares in one file, those of NYSE and others in the second.
/// Leaves out warrants, rights, units, notes and preferred shares.
pub fn parse_us(body: &[u8]) -> Result<Vec<Instrument>, Error> {
    let bad = || Error::Failed("unreadable US share list".into());
    let text = std::str::from_utf8(body).map_err(|_| bad())?;
    let mut lines = text.lines();
    let head: Vec<_> = lines.next().unwrap_or_default().split('|').collect();
    let column = |name| head.iter().position(|h| *h == name).ok_or_else(bad);
    let (name, test, etf) = (
        column("Security Name")?,
        column("Test Issue")?,
        column("ETF")?,
    );
    let nasdaq = head[0] == "Symbol";
    Ok(lines
        .map(|line| line.split('|').collect::<Vec<_>>())
        .filter(|row| row.len() == head.len() && row[test] == "N")
        .filter_map(|row| us_share(row[0], row[name].trim(), row[etf] == "Y", nasdaq))
        .collect())
}

fn us_share(symbol: &str, name: &str, etf: bool, nasdaq: bool) -> Option<Instrument> {
    const OTHER: [&str; 8] = [
        "WARRANT",
        "WARRANTS",
        "RIGHT",
        "RIGHTS",
        "PREFERRED",
        "PREFERENCE",
        "NOTES",
        "DEBENTURES",
    ];
    const KIND: [&str; 5] = [
        " - ",
        " Common S",
        " Ordinary S",
        " American Depositary ",
        " Class ",
    ];
    let (letters, class) = symbol.split_once('.').unwrap_or((symbol, ""));
    let plain = |text: &str| text.chars().all(|c| c.is_ascii_uppercase());
    if letters.is_empty() || !plain(letters) || !plain(class) || class.len() > 1 || class == "U" {
        return None;
    }
    let mut name = name;
    if !etf {
        let upper = name.to_uppercase();
        if upper
            .split(|c: char| !c.is_alphanumeric())
            .any(|word| OTHER.contains(&word))
            || (nasdaq && symbol.len() == 5 && symbol.ends_with('U'))
        {
            return None;
        }
        let end = KIND.iter().filter_map(|kind| name.find(kind)).min();
        name = &name[..end.unwrap_or(name.len())];
    }
    Some(Instrument {
        segment: Segment::UsEquity,
        symbol: symbol.into(),
        name: name.trim().into(),
        isin: None,
        ids: BTreeMap::from([(SourceId::Alpaca, symbol.into())]),
        expiry: None,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Scheme {
    scheme_code: u32,
    scheme_name: String,
    isin_growth: Option<String>,
    isin_div_reinvestment: Option<String>,
}

#[derive(Deserialize)]
struct Row {
    segment: String,
    instrument_key: String,
    exchange_token: String,
    trading_symbol: String,
    #[serde(default)]
    name: String,
    isin: Option<String>,
    #[serde(default)]
    instrument_type: String,
    expiry: Option<i64>,
}

impl Row {
    fn into_instrument(self) -> Option<Instrument> {
        let token = &self.exchange_token;
        let (segment, angel_one) = match self.segment.as_str() {
            "NSE_EQ" => (Segment::NseEquity, Some(format!("NSE:{token}"))),
            "BSE_EQ" => (Segment::BseEquity, Some(format!("BSE:{token}"))),
            "NSE_FO" => (Segment::NseDerivative, Some(format!("NFO:{token}"))),
            "BSE_FO" => (Segment::BseDerivative, Some(format!("BFO:{token}"))),
            "NSE_INDEX" => (Segment::NseIndex, Some(format!("NSE:999{token}"))),
            // Angel One numbers BSE indices its own way.
            "BSE_INDEX" => {
                let id = match self.trading_symbol.as_str() {
                    "SENSEX" => Some("BSE:99919000".to_owned()),
                    "BANKEX" => Some("BSE:99919012".to_owned()),
                    _ => None,
                };
                (Segment::BseIndex, id)
            }
            "MCX_FO" => (Segment::Commodity, None),
            _ => return None,
        };
        let segment = if is_bond(segment, &self.instrument_type) {
            Segment::Bond
        } else {
            segment
        };
        let mut ids = BTreeMap::from([(SourceId::Upstox, self.instrument_key)]);
        ids.extend(angel_one.map(|id| (SourceId::AngelOne, id)));
        Some(Instrument {
            segment,
            symbol: self.trading_symbol,
            name: self.name,
            isin: self.isin,
            ids,
            expiry: self
                .expiry
                .and_then(|ms| Timestamp::from_millisecond(ms).ok())
                .map(|t| t.to_zoned_datetime(india_time()).date()),
        })
    }
}
