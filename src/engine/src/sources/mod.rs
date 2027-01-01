mod alpaca;
mod angel_one;
mod coingecko;
pub(crate) mod coinpaprika;
mod metalcharts;
mod published;
mod upstox;
pub(crate) mod upstox_open;

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use futures_util::future::join_all;
use jiff::{
    Timestamp,
    civil::{Date, Time},
    tz::TimeZone,
};
pub use reqwest::Client;
use reqwest::{Response, StatusCode, header::RETRY_AFTER};
use serde::{Deserialize, Serialize};

use crate::{Error, Quote};

pub use alpaca::Alpaca;
pub use angel_one::AngelOne;
pub use coingecko::CoinGecko;
pub use coinpaprika::CoinPaprika;
pub use metalcharts::MetalCharts;
pub use published::Published;
pub use upstox::Upstox;
pub use upstox_open::UpstoxOpen;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceId {
    Upstox,
    UpstoxOpen,
    AngelOne,
    Alpaca,
    #[serde(rename = "coingecko")]
    CoinGecko,
    #[serde(rename = "metalcharts")]
    MetalCharts,
    #[serde(rename = "coinpaprika")]
    CoinPaprika,
    Frankfurter,
    #[serde(rename = "mfapi")]
    MfApi,
    Treasury,
    Ecb,
}

impl SourceId {
    /// Slow enough to stay inside the source's free daily or monthly allowance.
    pub fn poll_every(self) -> Duration {
        Duration::from_secs(match self {
            Self::Upstox | Self::AngelOne => 30,
            Self::UpstoxOpen | Self::Alpaca => 60,
            Self::MetalCharts => 120,
            Self::CoinGecko => 300,
            Self::CoinPaprika => 900,
            Self::Frankfurter | Self::MfApi | Self::Treasury | Self::Ecb => 3600,
        })
    }

    /// Key into `Instrument::ids`.
    pub(crate) fn id_key(self) -> Self {
        match self {
            Self::UpstoxOpen => Self::Upstox,
            other => other,
        }
    }

    /// Link that has to be visible next to the price.
    pub fn credit(self) -> Option<(&'static str, &'static str)> {
        match self {
            Self::Upstox | Self::UpstoxOpen | Self::AngelOne | Self::Alpaca => None,
            Self::CoinGecko => Some(("Data provided by CoinGecko", "https://www.coingecko.com")),
            Self::MetalCharts => Some(("Metal prices by MetalCharts", "https://metalcharts.org")),
            Self::CoinPaprika => Some(("Powered by CoinPaprika", "https://coinpaprika.com")),
            Self::Frankfurter => Some((
                "Central bank rates from Frankfurter",
                "https://frankfurter.dev",
            )),
            Self::MfApi => Some((
                "Fund values from AMFI through mfapi.in",
                "https://www.mfapi.in",
            )),
            Self::Treasury => Some(("Yields from the US Treasury", "https://home.treasury.gov")),
            Self::Ecb => Some(("Source: ECB statistics.", "https://data.ecb.europa.eu")),
        }
    }
}

#[async_trait]
pub trait PriceSource: Send + Sync {
    fn id(&self) -> SourceId;
    fn batch_size(&self) -> usize;
    fn limits(&self) -> &'static [(usize, Duration)];

    /// Takes at most `batch_size` ids and leaves out the ones without a price.
    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error>;
}

pub fn http_client() -> Client {
    Client::builder()
        .user_agent(concat!("Stockisticated/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(10))
        .build()
        .expect("TLS setup")
}

fn retry_after(response: &Response) -> Duration {
    response
        .headers()
        .get(RETRY_AFTER)
        .and_then(|v| v.to_str().ok()?.parse().ok())
        .map(Duration::from_secs)
        .unwrap_or_default()
}

pub(crate) fn check(response: Response) -> Result<Response, Error> {
    match response.status() {
        StatusCode::UNAUTHORIZED => Err(Error::LoginNeeded),
        StatusCode::FORBIDDEN => Err(Error::NoPermission),
        // CoinPaprika answers 402 once the free monthly allowance is used up.
        StatusCode::TOO_MANY_REQUESTS | StatusCode::PAYMENT_REQUIRED => Err(Error::RateLimited {
            retry_in: retry_after(&response),
        }),
        // Upstox answers 400 for a contract that has expired.
        StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND => Err(Error::NoData),
        status if !status.is_success() => Err(Error::Failed(status.to_string())),
        _ => Ok(response),
    }
}

/// Reads ids side by side for sources that take one per request.
async fn each<F>(ids: &[&str], read: impl Fn(String) -> F) -> Result<HashMap<String, Quote>, Error>
where
    F: Future<Output = Result<Option<Quote>, Error>>,
{
    let results = join_all(ids.iter().map(|id| read((*id).to_owned()))).await;
    let mut quotes = HashMap::new();
    for (id, result) in ids.iter().zip(results) {
        match result {
            Ok(Some(quote)) => {
                quotes.insert((*id).to_owned(), quote);
            }
            Ok(None) | Err(Error::NoData) => {}
            Err(e) => return Err(e),
        }
    }
    Ok(quotes)
}

fn start_of(day: Date) -> Option<Timestamp> {
    TimeZone::UTC
        .to_timestamp(day.to_datetime(Time::midnight()))
        .ok()
}

fn positive(value: Option<f64>) -> Option<f64> {
    value.filter(|v| *v > 0.0)
}
