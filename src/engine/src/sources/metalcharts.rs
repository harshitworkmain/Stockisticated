use std::{
    collections::{BTreeMap, HashMap},
    sync::Mutex,
    time::{Duration, Instant},
};

use async_trait::async_trait;
use futures_util::future::join;
use jiff::{Timestamp, tz::TimeZone};
use reqwest::Client;
use serde::Deserialize;

use super::{PriceSource, Published, SourceId, check, positive};
use crate::{Candle, Currency, Error, Instrument, Quote, Segment};

const LIMITS: &[(usize, Duration)] = &[
    (30, Duration::from_secs(60)),
    (1500, Duration::from_secs(86_400)),
];

const KEEP_DAYS: Duration = Duration::from_secs(3600);

/// Gold only. Other metals need a key with 200 requests a month.
pub struct MetalCharts {
    http: Client,
    base: String,
    rates: Published,
    days: Mutex<Option<(Instant, Vec<Candle>)>>,
}

impl MetalCharts {
    pub fn new(http: Client) -> Self {
        Self {
            rates: Published::frankfurter(http.clone()),
            ..Self::with_base(http, "https://api.metalcharts.org")
        }
    }

    pub fn with_base(http: Client, base: &str) -> Self {
        Self {
            rates: Published::with_base(http.clone(), SourceId::Frankfurter, base),
            http,
            base: base.to_owned(),
            days: Mutex::default(),
        }
    }

    /// There are no past prices without a key, so gold is measured from the central banks' daily rate.
    async fn recent_days(&self) -> Vec<Candle> {
        let known = self.days.lock().expect("not poisoned").clone();
        if let Some((at, days)) = &known
            && at.elapsed() < KEEP_DAYS
        {
            return days.clone();
        }
        let Ok(days) = self.rates.days("XAU", 14).await else {
            return known.map(|(_, days)| days).unwrap_or_default();
        };
        *self.days.lock().expect("not poisoned") = Some((Instant::now(), days.clone()));
        days
    }

    pub fn gold() -> Instrument {
        Instrument {
            segment: Segment::Metal,
            symbol: "XAU".into(),
            name: "Gold".into(),
            isin: None,
            ids: BTreeMap::from([(SourceId::MetalCharts, "XAU".into())]),
            expiry: None,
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
        let request = self.http.get(format!("{}/v1/gold", self.base)).send();
        let (response, days) = join(request, self.recent_days()).await;
        let response = response?;
        let fetched_at = Timestamp::now();
        let gold: Gold = check(response)?.json().await?;
        if (gold.currency.as_str(), gold.unit.as_str()) != ("USD", "toz") {
            return Err(Error::Failed("unexpected currency or unit".into()));
        }
        let today = fetched_at.to_zoned_datetime(TimeZone::UTC).date();
        let before = days.iter().rfind(|day| day.date < today);
        let quote = positive(gold.price).map(|price| Quote {
            price,
            currency: Some(Currency::Usd),
            base: before.map(|day| day.close),
            open: None,
            high: None,
            low: None,
            volume: None,
            source: SourceId::MetalCharts,
            as_of: gold.timestamp.and_then(|t| t.parse().ok()),
            daily: false,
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
