mod angel_one;
mod coingecko;
mod metalcharts;
mod upstox;

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use reqwest::{Client, Response, StatusCode, header::RETRY_AFTER};
use serde::{Deserialize, Serialize};

use crate::{Error, Quote};

pub use angel_one::AngelOne;
pub use coingecko::CoinGecko;
pub use metalcharts::MetalCharts;
pub use upstox::Upstox;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceId {
    Upstox,
    AngelOne,
    #[serde(rename = "coingecko")]
    CoinGecko,
    #[serde(rename = "metalcharts")]
    MetalCharts,
}

impl SourceId {
    /// Slow enough to stay inside the source's free daily or monthly allowance.
    pub fn poll_every(self) -> Duration {
        Duration::from_secs(match self {
            Self::Upstox | Self::AngelOne => 30,
            Self::MetalCharts => 120,
            Self::CoinGecko => 300,
        })
    }

    /// Link that has to be visible next to the price.
    pub fn credit(self) -> Option<(&'static str, &'static str)> {
        match self {
            Self::Upstox | Self::AngelOne => None,
            Self::CoinGecko => Some(("Data provided by CoinGecko", "https://www.coingecko.com")),
            Self::MetalCharts => Some(("Metal prices by MetalCharts", "https://metalcharts.org")),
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

fn check(response: Response) -> Result<Response, Error> {
    match response.status() {
        StatusCode::UNAUTHORIZED => Err(Error::LoginNeeded),
        StatusCode::FORBIDDEN => Err(Error::NoPermission),
        StatusCode::TOO_MANY_REQUESTS => Err(Error::RateLimited {
            retry_in: retry_after(&response),
        }),
        status if !status.is_success() => Err(Error::Failed(status.to_string())),
        _ => Ok(response),
    }
}

fn positive(value: Option<f64>) -> Option<f64> {
    value.filter(|v| *v > 0.0)
}
