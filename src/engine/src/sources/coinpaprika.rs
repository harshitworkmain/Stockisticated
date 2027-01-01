use std::{
    collections::{BTreeMap, HashMap},
    time::Duration,
};

use async_trait::async_trait;
use reqwest::Client;
use serde::Deserialize;

use super::{PriceSource, SourceId, check, each, positive};
use crate::{Candle, Currency, Error, Instrument, Quote, Segment};

const LIMITS: &[(usize, Duration)] =
    &[(2, Duration::from_secs(1)), (30, Duration::from_secs(3600))];
pub(crate) const BASE: &str = "https://api.coinpaprika.com";

/// Free without a key for personal use, 20,000 requests a month.
pub struct CoinPaprika {
    http: Client,
    base: String,
    currency: Currency,
}

impl CoinPaprika {
    pub fn new(http: Client, currency: Currency) -> Self {
        Self::with_base(http, currency, BASE)
    }

    pub fn with_base(http: Client, currency: Currency, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
            currency,
        }
    }

    pub async fn search(&self, query: &str) -> Result<Vec<Instrument>, Error> {
        let response = self
            .http
            .get(format!("{}/v1/search/", self.base))
            .query(&[("q", query), ("c", "currencies"), ("limit", "20")])
            .send()
            .await?;
        let found: Found = check(response)?.json().await?;
        Ok(found
            .currencies
            .into_iter()
            .filter(|coin| coin.is_active)
            .map(|coin| Instrument {
                segment: Segment::Crypto,
                symbol: coin.symbol,
                name: coin.name,
                isin: None,
                ids: BTreeMap::from([(SourceId::CoinPaprika, coin.id)]),
                expiry: None,
            })
            .collect())
    }

    async fn read(&self, id: &str) -> Result<Option<Quote>, Error> {
        let code = self.currency.code().to_uppercase();
        let response = self
            .http
            .get(format!("{}/v1/tickers/{id}", self.base))
            .query(&[("quotes", &code)])
            .send()
            .await?;
        let mut coin: Coin = check(response)?.json().await?;
        let Some(ticker) = coin.quotes.remove(&code) else {
            return Ok(None);
        };
        Ok(positive(Some(ticker.price)).map(|price| Quote {
            base: positive(
                ticker
                    .percent_change_24h
                    .map(|pct| price / (1.0 + pct / 100.0)),
            ),
            as_of: coin.last_updated.and_then(|t| t.parse().ok()),
            ..Quote::new(price, Some(self.currency), SourceId::CoinPaprika)
        }))
    }
}

#[async_trait]
impl PriceSource for CoinPaprika {
    fn id(&self) -> SourceId {
        SourceId::CoinPaprika
    }

    fn batch_size(&self) -> usize {
        5
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        each(ids, |id| async move { self.read(&id).await }).await
    }
}

/// The free history is in dollars only.
pub(crate) async fn dollars(
    http: &Client,
    base: &str,
    id: &str,
    from: jiff::civil::Date,
) -> Result<Vec<Candle>, Error> {
    let response = http
        .get(format!("{base}/v1/tickers/{id}/historical"))
        .query(&[("start", from.to_string().as_str()), ("interval", "1d")])
        .send()
        .await?;
    let points: Vec<Point> = check(response)?.json().await?;
    Ok(points
        .into_iter()
        .filter_map(|p| Some(Candle::close(p.timestamp.get(..10)?.parse().ok()?, p.price)))
        .collect())
}

#[derive(Deserialize)]
struct Found {
    currencies: Vec<Listed>,
}

#[derive(Deserialize)]
struct Listed {
    id: String,
    symbol: String,
    name: String,
    is_active: bool,
}

#[derive(Deserialize)]
struct Coin {
    last_updated: Option<String>,
    quotes: HashMap<String, Ticker>,
}

#[derive(Deserialize)]
struct Ticker {
    price: f64,
    percent_change_24h: Option<f64>,
}

#[derive(Deserialize)]
struct Point {
    timestamp: String,
    price: f64,
}
