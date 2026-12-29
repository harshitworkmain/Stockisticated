use std::{
    collections::{BTreeMap, HashMap},
    time::Duration,
};

use async_trait::async_trait;
use jiff::Timestamp;
use reqwest::Client;
use serde::Deserialize;

use super::{PriceSource, SourceId, check, positive};
use crate::{Currency, Error, Instrument, Quote, Segment};

const LIMITS: &[(usize, Duration)] = &[
    (30, Duration::from_secs(60)),
    (1500, Duration::from_secs(86_400)),
];

/// Gold only. Other metals need a key with 200 requests a month.
pub struct MetalCharts {
    http: Client,
    base: String,
}

impl MetalCharts {
    pub fn new(http: Client) -> Self {
        Self::with_base(http, "https://api.metalcharts.org")
    }

    pub fn with_base(http: Client, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
        }
    }

    pub fn gold() -> Instrument {
        Instrument {
            segment: Segment::Metal,
            symbol: "XAU".into(),
            name: "Gold".into(),
            isin: None,
            ids: BTreeMap::from([(SourceId::MetalCharts, "XAU".into())]),
        }
    }
}

#[async_trait]
impl PriceSource for MetalCharts {
    fn id(&self) -> SourceId {
        SourceId::MetalCharts
    }

    fn batch_size(&self) -> usize {
        1
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, _ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let response = self
            .http
            .get(format!("{}/v1/gold", self.base))
            .send()
            .await?;
        let fetched_at = Timestamp::now();
        let gold: Gold = check(response)?.json().await?;
        if (gold.currency.as_str(), gold.unit.as_str()) != ("USD", "toz") {
            return Err(Error::Failed("unexpected currency or unit".into()));
        }
        let quote = positive(gold.price).map(|price| Quote {
            price,
            currency: Currency::Usd,
            base: None,
            open: None,
            high: None,
            low: None,
            volume: None,
            source: SourceId::MetalCharts,
            as_of: gold.timestamp.and_then(|t| t.parse().ok()),
            fetched_at,
        });
        Ok(quote.map(|q| (gold.symbol, q)).into_iter().collect())
    }
}

#[derive(Deserialize)]
struct Gold {
    symbol: String,
    price: Option<f64>,
    currency: String,
    unit: String,
    timestamp: Option<String>,
}
