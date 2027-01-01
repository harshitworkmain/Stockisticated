use jiff::{Timestamp, ToSpan, civil::Date};
use reqwest::Client;
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, Serialize};

use crate::{
    Currency, Error, Instrument, SourceId,
    market::india_time,
    sources::{Alpaca, Published, check, coinpaprika, upstox_open},
};

const UPSTOX: &str = "https://api.upstox.com";
const YEAR: i32 = 366;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Candle {
    pub date: Date,
    pub open: Option<f64>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub close: f64,
    pub volume: Option<u64>,
}

impl Candle {
    pub(crate) fn close(date: Date, close: f64) -> Self {
        Self {
            date,
            open: None,
            high: None,
            low: None,
            close,
            volume: None,
        }
    }
}

/// A price and when it was seen.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Point {
    /// Milliseconds, as JavaScript counts them.
    pub time: i64,
    pub close: f64,
}

/// Today's prices minute by minute, where the source has them.
pub async fn minutes(
    http: &Client,
    instrument: &Instrument,
    alpaca: Option<&SecretString>,
) -> Result<Vec<Point>, Error> {
    if let Some(symbol) = instrument.id(SourceId::Alpaca) {
        let key = alpaca.ok_or(Error::LoginNeeded)?;
        return Alpaca::new(http.clone(), key.clone()).minutes(symbol).await;
    }
    let Some(id) = instrument.id(SourceId::Upstox) else {
        return Ok(Vec::new());
    };
    let minutes = upstox_open::minutes(http, UPSTOX, id).await?;
    let Some(day) = minutes.last().map(|m| upstox_open::trading_day(m.at)) else {
        return Ok(Vec::new());
    };
    Ok(minutes
        .into_iter()
        .filter(|m| upstox_open::trading_day(m.at) == day)
        .map(|m| Point {
            time: m.at.as_millisecond(),
            close: m.close,
        })
        .collect())
}

/// One year of daily prices, oldest first.
pub async fn history(
    http: &Client,
    instrument: &Instrument,
    coingecko: Option<&SecretString>,
    alpaca: Option<&SecretString>,
    currency: Currency,
) -> Result<Vec<Candle>, Error> {
    if let Some(id) = instrument.id(SourceId::Upstox) {
        return upstox(http, UPSTOX, id, YEAR).await;
    }
    if let Some(symbol) = instrument.id(SourceId::Alpaca) {
        let key = alpaca.ok_or(Error::LoginNeeded)?;
        return Alpaca::new(http.clone(), key.clone())
            .days(symbol, YEAR)
            .await;
    }
    if let Some(metal) = instrument.id(SourceId::MetalCharts) {
        return Published::frankfurter(http.clone()).days(metal, YEAR).await;
    }
    for (id, source) in [
        (
            SourceId::Frankfurter,
            Published::frankfurter as fn(Client) -> Published,
        ),
        (SourceId::MfApi, Published::mfapi),
        (SourceId::Treasury, Published::treasury),
        (SourceId::Ecb, Published::ecb),
    ] {
        if let Some(id) = instrument.id(id) {
            return source(http.clone()).days(id, YEAR).await;
        }
    }
    let gecko = instrument.id(SourceId::CoinGecko);
    if let (Some(id), Some(key)) = (gecko, coingecko) {
        return coingecko_days(http, id, key, currency).await;
    }
    if let Some(id) = instrument.id(SourceId::CoinPaprika) {
        let from = Timestamp::now()
            .to_zoned_datetime(jiff::tz::TimeZone::UTC)
            .date()
            .saturating_sub(364.days());
        let coins = coinpaprika::dollars(http, coinpaprika::BASE, id, from).await?;
        if currency == Currency::Usd {
            return Ok(coins);
        }
        let rates = Published::frankfurter(http.clone())
            .days("USD", YEAR + 7)
            .await?;
        return Ok(in_rupees(coins, &rates));
    }
    Err(if gecko.is_some() {
        Error::LoginNeeded
    } else {
        Error::NotCovered
    })
}

fn in_rupees(coins: Vec<Candle>, rates: &[Candle]) -> Vec<Candle> {
    coins
        .into_iter()
        .filter_map(|day| {
            let next = rates.partition_point(|rate| rate.date <= day.date);
            let rate = rates.get(next.saturating_sub(1))?;
            Some(Candle::close(day.date, day.close * rate.close))
        })
        .collect()
}

async fn coingecko_days(
    http: &Client,
    id: &str,
    key: &SecretString,
    currency: Currency,
) -> Result<Vec<Candle>, Error> {
    let response = http
        .get(format!(
            "https://api.coingecko.com/api/v3/coins/{id}/market_chart"
        ))
        .query(&[
            ("vs_currency", currency.code()),
            ("days", "365"),
            ("interval", "daily"),
        ])
        .header("x-cg-demo-api-key", key.expose_secret())
        .send()
        .await?;
    let mut chart: Chart = check(response)?.json().await?;
    // The last point is the price right now, not a finished day.
    chart.prices.pop();
    Ok(chart
        .prices
        .into_iter()
        .filter_map(|(ms, close)| {
            let time = Timestamp::from_millisecond(ms as i64).ok()?;
            Some(Candle::close(
                time.to_zoned_datetime(jiff::tz::TimeZone::UTC).date(),
                close,
            ))
        })
        .collect())
}

pub(crate) fn in_path(id: &str) -> String {
    id.replace('^', "%5E")
        .replace('|', "%7C")
        .replace(' ', "%20")
}

/// Upstox serves daily prices without a login.
pub(crate) async fn upstox(
    http: &Client,
    base: &str,
    id: &str,
    days: i32,
) -> Result<Vec<Candle>, Error> {
    let today = Timestamp::now().to_zoned_datetime(india_time()).date();
    let from = today.saturating_sub(days.days());
    let world = id.starts_with("GLOBAL_");
    let id = in_path(id);
    let response = http
        .get(format!(
            "{base}/v3/historical-candle/{id}/days/1/{today}/{from}"
        ))
        .header("Accept", "application/json")
        .send()
        .await?;
    let body: Days = check(response)?.json().await?;
    let days = body
        .data
        .candles
        .into_iter()
        .rev()
        .filter_map(|(time, open, high, low, close, volume, _)| {
            Some(Candle {
                date: time.get(..10)?.parse().ok()?,
                open: Some(open),
                high: Some(high),
                low: Some(low),
                close,
                volume: Some(volume as u64),
            })
        })
        .collect();
    Ok(if world { without_holidays(days) } else { days })
}

/// A foreign market's holiday comes as a day that only repeats the last close.
fn without_holidays(days: Vec<Candle>) -> Vec<Candle> {
    let before: Vec<_> = days.iter().map(|day| day.close).collect();
    days.into_iter()
        .enumerate()
        .filter(|(i, day)| {
            let same = i.checked_sub(1).map(|i| before[i]);
            [day.open, day.high, day.low, Some(day.close)] != [same; 4]
        })
        .map(|(_, day)| day)
        .collect()
}

#[derive(Deserialize)]
struct Days {
    data: Candles,
}

#[derive(Deserialize)]
struct Candles {
    candles: Vec<(String, f64, f64, f64, f64, f64, f64)>,
}

#[derive(Deserialize)]
struct Chart {
    prices: Vec<(f64, f64)>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_repeat_of_the_last_close_is_a_holiday() {
        let flat = |date: &str, close| Candle {
            open: Some(close),
            high: Some(close),
            low: Some(close),
            ..Candle::close(date.parse().unwrap(), close)
        };
        let days = vec![
            flat("2026-12-29", 100.0),
            flat("2026-12-30", 105.0),
            flat("2026-12-31", 105.0),
        ];
        assert_eq!(without_holidays(days.clone()), days[..2]);
    }
}
