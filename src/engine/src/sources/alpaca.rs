use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use futures_util::future::try_join;
use jiff::{SignedDuration, Timestamp, civil::Date, tz::TimeZone};
use reqwest::Client;
use secrecy::{ExposeSecret, SecretString};
use serde::{Deserialize, de::DeserializeOwned};

use super::{PriceSource, SourceId, check};
use crate::{Candle, Currency, Error, Market, Point, Quote};

// Each reading takes two of the 200 requests a minute.
const LIMITS: &[(usize, Duration)] = &[(90, Duration::from_secs(60))];

/// The free plan has live trades from one exchange, IEX, and those of all exchanges
/// once they are 15 minutes old.
const DELAY: SignedDuration = SignedDuration::from_mins(16);

pub struct Alpaca {
    http: Client,
    base: String,
    key: SecretString,
}

impl Alpaca {
    /// `key` is the key id and the secret key with a colon between them.
    pub fn new(http: Client, key: SecretString) -> Self {
        Self::with_base(http, key, "https://data.alpaca.markets")
    }

    pub fn with_base(http: Client, key: SecretString, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
            key,
        }
    }

    async fn get<T: DeserializeOwned>(
        &self,
        path: &str,
        query: &[(&str, &str)],
    ) -> Result<T, Error> {
        let (id, secret) = self
            .key
            .expose_secret()
            .split_once(':')
            .ok_or(Error::LoginNeeded)?;
        let response = self
            .http
            .get(format!("{}/v2/stocks/{path}", self.base))
            .query(query)
            .header("APCA-API-KEY-ID", id)
            .header("APCA-API-SECRET-KEY", secret)
            .send()
            .await?;
        // A wrong key gets 401 or 403, depending on what is wrong with it.
        match check(response) {
            Err(Error::NoPermission) => Err(Error::LoginNeeded),
            other => Ok(other?.json().await?),
        }
    }

    async fn bars(
        &self,
        symbols: &str,
        step: &str,
        from: Timestamp,
        to: Timestamp,
    ) -> Result<HashMap<String, Vec<Bar>>, Error> {
        let query = [
            ("symbols", symbols),
            ("timeframe", step),
            ("start", &from.to_string()),
            ("end", &to.to_string()),
            ("feed", "sip"),
            ("adjustment", "split"),
            ("limit", "10000"),
        ];
        Ok(self
            .get::<Bars>("bars", &query)
            .await?
            .bars
            .unwrap_or_default())
    }

    pub async fn days(&self, symbol: &str, days: i32) -> Result<Vec<Candle>, Error> {
        let to = Timestamp::now() - DELAY;
        let from = to - SignedDuration::from_hours(i64::from(days) * 24);
        let mut bars = self.bars(symbol, "1Day", from, to).await?;
        let bars = bars.remove(symbol).unwrap_or_default();
        Ok(bars.into_iter().map(Bar::candle).collect())
    }

    pub async fn minutes(&self, symbol: &str) -> Result<Vec<Point>, Error> {
        let now = Timestamp::now();
        let (open, close) = Market::UnitedStates.latest_session(now);
        let to = close.min(now - DELAY);
        if to <= open {
            return Ok(Vec::new());
        }
        let mut bars = self.bars(symbol, "1Min", open, to).await?;
        let bars = bars.remove(symbol).unwrap_or_default();
        Ok(bars
            .into_iter()
            .map(|bar| Point {
                time: bar.t.as_millisecond(),
                close: bar.c,
            })
            .collect())
    }
}

#[async_trait]
impl PriceSource for Alpaca {
    fn id(&self) -> SourceId {
        SourceId::Alpaca
    }

    fn batch_size(&self) -> usize {
        100
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        let now = Timestamp::now();
        let symbols = ids.join(",");
        let to = now - DELAY;
        let from = to - SignedDuration::from_hours(12 * 24);
        let live = [("symbols", symbols.as_str()), ("feed", "iex")];
        let (live, mut days) = try_join(
            self.get::<Trades>("trades/latest", &live),
            self.bars(&symbols, "1Day", from, to),
        )
        .await?;
        let live = live.trades.unwrap_or_default();
        Ok(ids
            .iter()
            .filter_map(|&id| {
                let days = days.remove(id).unwrap_or_default();
                let days: Vec<_> = days.into_iter().map(Bar::candle).collect();
                Some((id.to_owned(), quote(live.get(id), &days, now)?))
            })
            .collect())
    }
}

/// Same rules as `alpacaQuote` in src/core/src/sources/alpaca.js.
fn quote(trade: Option<&Trade>, days: &[Candle], now: Timestamp) -> Option<Quote> {
    let (open, close) = Market::UnitedStates.latest_session(now);
    let day = new_york_day(open);
    let bar = days.iter().rfind(|d| d.date == day);
    let over = now >= close + DELAY;
    // Trades before the open and after the close don't count towards the day.
    let trade = trade.filter(|t| t.t >= open && t.t <= close);

    let (price, as_of, bar) = match (trade, bar) {
        (Some(trade), bar) if !over && (bar.is_none() || trade.t >= now - DELAY) => {
            (trade.p, trade.t, bar)
        }
        (_, Some(bar)) => (bar.close, close.min(now - DELAY), Some(bar)),
        _ => {
            let last = days.iter().rfind(|d| d.date < day)?;
            (last.close, us_close(last.date)?, Some(last))
        }
    };
    let day = bar.map_or(day, |b| b.date);
    Some(Quote {
        base: days.iter().rfind(|d| d.date < day).map(|d| d.close),
        open: bar.and_then(|b| b.open),
        high: bar.and_then(|b| b.high).map(|h| h.max(price)),
        low: bar.and_then(|b| b.low).map(|l| l.min(price)),
        volume: bar.and_then(|b| b.volume),
        as_of: Some(as_of),
        ..Quote::new(price, Some(Currency::Usd), SourceId::Alpaca)
    })
}

fn new_york_day(at: Timestamp) -> Date {
    let zone = TimeZone::get("America/New_York").unwrap_or(TimeZone::UTC);
    at.to_zoned_datetime(zone).date()
}

fn us_close(day: Date) -> Option<Timestamp> {
    let evening = TimeZone::UTC
        .to_timestamp(day.to_datetime(jiff::civil::time(23, 59, 0, 0)))
        .ok()?;
    Some(Market::UnitedStates.latest_session(evening).1)
}

#[derive(Deserialize)]
struct Trades {
    trades: Option<HashMap<String, Trade>>,
}

#[derive(Deserialize)]
struct Trade {
    t: Timestamp,
    p: f64,
}

#[derive(Deserialize)]
struct Bars {
    bars: Option<HashMap<String, Vec<Bar>>>,
}

#[derive(Deserialize)]
struct Bar {
    t: Timestamp,
    o: f64,
    h: f64,
    l: f64,
    c: f64,
    v: f64,
}

impl Bar {
    fn candle(self) -> Candle {
        Candle {
            date: new_york_day(self.t),
            open: Some(self.o),
            high: Some(self.h),
            low: Some(self.l),
            close: self.c,
            volume: Some(self.v as u64),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> Timestamp {
        text.parse().unwrap()
    }

    fn day(date: &str, close: f64) -> Candle {
        Candle {
            open: Some(close - 1.0),
            high: Some(close + 1.0),
            low: Some(close - 2.0),
            volume: Some(1000),
            ..Candle::close(date.parse().unwrap(), close)
        }
    }

    fn trade(t: &str, p: f64) -> Trade {
        Trade { t: at(t), p }
    }

    #[test]
    fn live_price_then_official_close() {
        let days = [day("2026-12-31", 100.0), day("2027-01-04", 102.0)];
        // 1 January is a holiday, so Monday is measured from 31 December.
        let live = trade("2027-01-04T15:59:30Z", 104.0);
        let q = quote(Some(&live), &days, at("2027-01-04T16:00:00Z")).unwrap();
        assert_eq!((q.price, q.base, q.high), (104.0, Some(100.0), Some(104.0)));
        assert_eq!(q.as_of, Some(live.t));

        let after = trade("2027-01-04T22:30:00Z", 90.0);
        let q = quote(Some(&after), &days, at("2027-01-05T02:00:00Z")).unwrap();
        assert_eq!((q.price, q.base), (102.0, Some(100.0)));
        assert_eq!(q.as_of, Some(at("2027-01-04T21:00:00Z")));

        // A quiet share: the day's price from all exchanges is newer than the one from IEX.
        let old = trade("2027-01-04T15:00:00Z", 99.0);
        let q = quote(Some(&old), &days, at("2027-01-04T18:00:00Z")).unwrap();
        assert_eq!(
            (q.price, q.as_of),
            (102.0, Some(at("2027-01-04T17:44:00Z")))
        );
    }

    #[test]
    fn holiday_keeps_the_last_session() {
        let days = [day("2026-12-30", 99.0), day("2026-12-31", 100.0)];
        let q = quote(None, &days, at("2027-01-01T18:00:00Z")).unwrap();
        assert_eq!((q.price, q.base), (100.0, Some(99.0)));
        assert_eq!(q.as_of, Some(at("2026-12-31T21:00:00Z")));
        assert!(quote(None, &[], at("2027-01-01T18:00:00Z")).is_none());
    }
}
