use std::{
    collections::{BTreeMap, HashMap},
    time::Duration,
};

use async_trait::async_trait;
use jiff::{Timestamp, civil::DateTime};
use reqwest::{Client, RequestBuilder, StatusCode};
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::json;

use super::{PriceSource, SourceId, positive, retry_after};
use crate::{Currency, Error, Quote, market::india_time};

const LIMITS: &[(usize, Duration)] = &[(1, Duration::from_secs(1))];

pub struct AngelOne {
    http: Client,
    base: String,
    api_key: SecretString,
    jwt: SecretString,
}

impl AngelOne {
    pub const BASE: &str = "https://apiconnect.angelone.in";

    /// Takes the six-digit code, so the TOTP secret never has to be stored.
    pub async fn login(
        http: Client,
        base: &str,
        api_key: SecretString,
        client_code: &str,
        pin: &SecretString,
        totp: &str,
    ) -> Result<Self, Error> {
        let request = http
            .post(format!(
                "{base}/rest/auth/angelbroking/user/v1/loginByPassword"
            ))
            .json(&json!({
                "clientcode": client_code,
                "password": pin.expose_secret(),
                "totp": totp,
            }));
        let session: Session = send(request, &api_key).await?;
        let jwt = session.jwt.trim_start_matches("Bearer ").to_owned();
        Ok(Self::resume(http, base, api_key, jwt.into()))
    }

    /// Continues a session from an earlier login. Angel One ends them at midnight.
    pub fn resume(http: Client, base: &str, api_key: SecretString, jwt: SecretString) -> Self {
        Self {
            http,
            base: base.to_owned(),
            api_key,
            jwt,
        }
    }

    pub fn jwt(&self) -> &SecretString {
        &self.jwt
    }
}

#[async_trait]
impl PriceSource for AngelOne {
    fn id(&self) -> SourceId {
        SourceId::AngelOne
    }

    fn batch_size(&self) -> usize {
        50
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let mut tokens: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for (exchange, token) in ids.iter().filter_map(|id| id.split_once(':')) {
            tokens.entry(exchange).or_default().push(token);
        }
        let request = self
            .http
            .post(format!(
                "{}/rest/secure/angelbroking/market/v1/quote/",
                self.base
            ))
            .bearer_auth(self.jwt.expose_secret())
            .json(&json!({ "mode": "FULL", "exchangeTokens": tokens }));

        let data: Quotes = send(request, &self.api_key).await?;
        let fetched_at = Timestamp::now();
        Ok(data
            .fetched
            .into_iter()
            .filter_map(|item| {
                let quote = Quote {
                    price: positive(item.ltp)?,
                    currency: Some(Currency::Inr),
                    base: positive(item.close),
                    open: positive(item.open),
                    high: positive(item.high),
                    low: positive(item.low),
                    volume: item.trade_volume,
                    source: SourceId::AngelOne,
                    as_of: item.exch_feed_time.as_deref().and_then(exchange_time),
                    daily: false,
                    fetched_at,
                };
                Some((format!("{}:{}", item.exchange, item.symbol_token), quote))
            })
            .collect())
    }
}

async fn send<T: DeserializeOwned>(
    request: RequestBuilder,
    api_key: &SecretString,
) -> Result<T, Error> {
    // Angel One insists on the address headers. Its own SDK sends fixed values too.
    let response = request
        .header("Accept", "application/json")
        .header("X-UserType", "USER")
        .header("X-SourceID", "WEB")
        .header("X-ClientLocalIP", "127.0.0.1")
        .header("X-ClientPublicIP", "127.0.0.1")
        .header("X-MACAddress", "00:00:00:00:00:00")
        .header("X-PrivateKey", api_key.expose_secret())
        .send()
        .await?;

    let status = response.status();
    let retry_in = retry_after(&response);
    let text = response.text().await?;
    if status == StatusCode::TOO_MANY_REQUESTS || text.contains("exceeding access rate") {
        return Err(Error::RateLimited { retry_in });
    }
    let Ok(reply) = serde_json::from_str::<Reply>(&text) else {
        return Err(match status {
            StatusCode::UNAUTHORIZED => Error::LoginNeeded,
            StatusCode::FORBIDDEN => Error::NoPermission,
            s if s.is_success() => Error::Failed("unreadable response".into()),
            s => Error::Failed(s.to_string()),
        });
    };
    if !reply.ok {
        return Err(match reply.code.as_str() {
            "AG8001" | "AG8002" => Error::LoginNeeded,
            code => Error::Failed(format!("{} ({code})", reply.message)),
        });
    }
    serde_json::from_value(reply.data).map_err(|_| Error::Failed("unreadable response".into()))
}

fn exchange_time(text: &str) -> Option<Timestamp> {
    let local = DateTime::strptime("%d-%b-%Y %H:%M:%S", text).ok()?;
    india_time().to_timestamp(local).ok()
}

// Token errors come back as success/errorCode, everything else as status/errorcode.
#[derive(Deserialize)]
struct Reply {
    #[serde(alias = "status", alias = "success")]
    ok: bool,
    #[serde(default)]
    message: String,
    #[serde(default, alias = "errorcode", alias = "errorCode")]
    code: String,
    #[serde(default)]
    data: serde_json::Value,
}

#[derive(Deserialize)]
struct Session {
    #[serde(rename = "jwtToken")]
    jwt: String,
}

#[derive(Deserialize)]
struct Quotes {
    fetched: Vec<Item>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    exchange: String,
    symbol_token: String,
    ltp: Option<f64>,
    open: Option<f64>,
    high: Option<f64>,
    low: Option<f64>,
    close: Option<f64>,
    trade_volume: Option<u64>,
    exch_feed_time: Option<String>,
}
