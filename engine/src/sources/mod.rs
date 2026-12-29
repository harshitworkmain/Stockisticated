mod angel_one;
mod upstox;

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use reqwest::{Client, Response, header::RETRY_AFTER};
use serde::{Deserialize, Serialize};

use crate::{Error, Quote};

pub use angel_one::AngelOne;
pub use upstox::Upstox;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SourceId {
    Upstox,
    AngelOne,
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

fn positive(value: Option<f64>) -> Option<f64> {
    value.filter(|v| *v > 0.0)
}
