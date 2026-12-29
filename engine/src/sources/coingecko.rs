use std::{
    collections::{BTreeMap, HashMap},
    time::Duration,
};

use async_trait::async_trait;
use jiff::Timestamp;
use reqwest::{Client, Response};
use secrecy::{ExposeSecret, SecretString};
use serde::Deserialize;

use super::{PriceSource, SourceId, check, positive};
use crate::{Currency, Error, Instrument, Quote, Segment};

const LIMITS: &[(usize, Duration)] = &[(100, Duration::from_secs(60))];

pub struct CoinGecko {
    http: Client,
    base: String,
    key: SecretString,
    currency: Currency,
}

impl CoinGecko {
    /// `key` is the free Demo key.
    pub fn new(http: Client, key: SecretString, currency: Currency) -> Self {
        Self::with_base(http, key, currency, "https://api.coingecko.com")
    }

    pub fn with_base(http: Client, key: SecretString, currency: Currency, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
            key,
            currency,
        }
    }

    /// The 250 largest coins.
    pub async fn coins(&self) -> Result<Vec<Instrument>, Error> {
        let query = [("vs_currency", self.currency()), ("per_page", "250")];
        let coins: Vec<Coin> = self.get("coins/markets", &query).await?.json().await?;
        Ok(coins
            .into_iter()
            .map(|coin| Instrument {
                segment: Segment::Crypto,
                symbol: coin.symbol.to_uppercase(),
                name: coin.name,
                isin: None,
                ids: BTreeMap::from([(SourceId::CoinGecko, coin.id)]),
            })
            .collect())
    }

    async fn get(&self, path: &str, query: &[(&str, &str)]) -> Result<Response, Error> {
        let response = self
            .http
            .get(format!("{}/api/v3/{path}", self.base))
            .query(query)
            .header("x-cg-demo-api-key", self.key.expose_secret())
            .send()
            .await?;
        check(response)
    }

    fn currency(&self) -> &'static str {
        match self.currency {
            Currency::Inr => "inr",
            Currency::Usd => "usd",
        }
    }
}

#[async_trait]
impl PriceSource for CoinGecko {
    fn id(&self) -> SourceId {
        SourceId::CoinGecko
    }

    fn batch_size(&self) -> usize {
        250
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let query = [
            ("ids", ids.join(",")),
            ("vs_currencies", self.currency().into()),
            ("include_24hr_change", "true".into()),
            ("include_last_updated_at", "true".into()),
            ("precision", "full".into()),
        ];
        let query: Vec<_> = query.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let response = self.get("simple/price", &query).await?;
        let fetched_at = Timestamp::now();
        let coins: HashMap<String, HashMap<String, Option<f64>>> = response.json().await?;
        let change_field = format!("{}_24h_change", self.currency());

        Ok(coins
            .into_iter()
            .filter_map(|(id, fields)| {
                let field = |name: &str| fields.get(name).copied().flatten();
                let price = positive(field(self.currency()))?;
                let quote = Quote {
                    price,
                    currency: self.currency,
                    base: positive(field(&change_field).map(|pct| price / (1.0 + pct / 100.0))),
                    open: None,
                    high: None,
                    low: None,
                    volume: None,
                    source: SourceId::CoinGecko,
                    as_of: field("last_updated_at")
                        .and_then(|secs| Timestamp::from_second(secs as i64).ok()),
                    fetched_at,
                };
                Some((id, quote))
            })
            .collect())
    }
}

#[derive(Deserialize)]
struct Coin {
    id: String,
    symbol: String,
    name: String,
}
