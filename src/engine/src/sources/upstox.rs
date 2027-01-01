use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use futures_util::future::join_all;
use jiff::Timestamp;
use reqwest::Client;
use secrecy::{ExposeSecret, SecretString};
use serde::Deserialize;

use super::{PriceSource, SourceId, UpstoxOpen, check, positive, upstox_open::trading_day};
use crate::{Currency, Error, Quote};

const LIMITS: &[(usize, Duration)] = &[
    (50, Duration::from_secs(1)),
    (500, Duration::from_secs(60)),
    (2000, Duration::from_secs(1800)),
];

pub struct Upstox {
    http: Client,
    base: String,
    token: SecretString,
    open: UpstoxOpen,
}

impl Upstox {
    /// Works with the read-only Analytics Token, which can't place orders.
    pub fn new(http: Client, token: SecretString) -> Self {
        Self::with_base(http, token, "https://api.upstox.com")
    }

    pub fn with_base(http: Client, token: SecretString, base: &str) -> Self {
        Self {
            open: UpstoxOpen::with_base(http.clone(), base),
            http,
            base: base.to_owned(),
            token,
        }
    }
}

#[async_trait]
impl PriceSource for Upstox {
    fn id(&self) -> SourceId {
        SourceId::Upstox
    }

    // Upstox allows 500, but they all go in the URL and 200 keeps it under 8 KB.
    fn batch_size(&self) -> usize {
        200
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let response = self
            .http
            .get(format!("{}/v3/market-quote/quotes", self.base))
            .query(&[("instrument_key", ids.join(","))])
            .header("Accept", "application/json")
            .bearer_auth(self.token.expose_secret())
            .send()
            .await?;

        let fetched_at = Timestamp::now();
        let body: Body = check(response)?.json().await?;
        let mut quotes: HashMap<_, _> = body
            .data
            .into_values()
            .filter_map(|item| {
                let quote = Quote {
                    price: positive(item.last_price)?,
                    currency: Some(Currency::Inr),
                    base: positive(item.prev_close_price),
                    open: positive(item.ohlc.open),
                    high: positive(item.ohlc.high),
                    low: positive(item.ohlc.low),
                    volume: item.volume,
                    source: SourceId::Upstox,
                    // `timestamp` is when Upstox answered, so it can't show a price is old.
                    as_of: item.last_trade_time.and_then(|t| t.timestamp()),
                    daily: false,
                    fetched_at,
                };
                Some((item.instrument_token, quote))
            })
            .collect();
        // Upstox leaves the previous close of an index empty.
        join_all(
            quotes
                .iter_mut()
                .filter(|(_, quote)| quote.base.is_none())
                .map(|(id, quote)| async {
                    let today = trading_day(quote.as_of.unwrap_or(fetched_at));
                    let days = self.open.recent_days(id, fetched_at).await;
                    let days = days.unwrap_or_default();
                    quote.base = days.iter().rfind(|d| d.date < today).map(|d| d.close);
                }),
        )
        .await;
        Ok(quotes)
    }
}

#[derive(Deserialize)]
struct Body {
    data: HashMap<String, Item>,
}

#[derive(Deserialize)]
struct Item {
    instrument_token: String,
    last_price: Option<f64>,
    prev_close_price: Option<f64>,
    volume: Option<u64>,
    last_trade_time: Option<Millis>,
    #[serde(default)]
    ohlc: Ohlc,
}

#[derive(Deserialize, Default)]
struct Ohlc {
    open: Option<f64>,
    high: Option<f64>,
    low: Option<f64>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Millis {
    Number(i64),
    Text(String),
}

impl Millis {
    fn timestamp(self) -> Option<Timestamp> {
        let ms = match self {
            Self::Number(ms) => ms,
            Self::Text(text) => text.parse().ok()?,
        };
        Timestamp::from_millisecond(ms).ok().filter(|_| ms > 0)
    }
}
