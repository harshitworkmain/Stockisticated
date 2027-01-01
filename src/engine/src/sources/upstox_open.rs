use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use async_trait::async_trait;
use jiff::{SignedDuration, Timestamp, civil::Date};
use reqwest::Client;
use serde::Deserialize;

use super::{PriceSource, SourceId, check, each, positive};
use crate::{
    Candle, Currency, Error, Market, Quote, history,
    market::{india_close, india_time},
};

// Upstox allows 500 requests a minute and 2,000 in 30 minutes. One batch is up to 20 requests.
const LIMITS: &[(usize, Duration)] = &[
    (4, Duration::from_secs(1)),
    (25, Duration::from_secs(60)),
    (180, Duration::from_secs(1800)),
];
const KEEP_DAYS: Duration = Duration::from_secs(3600);
const ASK_AGAIN: Duration = Duration::from_secs(600);
const DAYS: i32 = 21;
const MINUTE: SignedDuration = SignedDuration::from_mins(1);

/// Prices by the minute, for people who haven't connected a broker.
pub struct UpstoxOpen {
    http: Client,
    base: String,
    days: Mutex<HashMap<String, (Instant, Vec<Candle>)>>,
    last: Mutex<HashMap<String, Quote>>,
}

impl UpstoxOpen {
    pub fn new(http: Client) -> Self {
        Self::with_base(http, "https://api.upstox.com")
    }

    pub fn with_base(http: Client, base: &str) -> Self {
        Self {
            http,
            base: base.to_owned(),
            days: Mutex::default(),
            last: Mutex::default(),
        }
    }

    pub(super) async fn recent_days(&self, id: &str, now: Timestamp) -> Result<Vec<Candle>, Error> {
        if let Some((until, days)) = self.days.lock().expect("not poisoned").get(id)
            && *until > Instant::now()
        {
            return Ok(days.clone());
        }
        let mut days = history::upstox(&self.http, &self.base, id, DAYS).await?;
        let mut keep = KEEP_DAYS;
        if is_exchange(id) && misses_last_session(&days, now) {
            // Upstox's network can repeat a reply from before the last session was added, for
            // most of a day. Another range is a new question, so its length changes each hour.
            let hour = now.to_zoned_datetime(india_time()).hour();
            let range = DAYS + 1 + i32::from(hour);
            days = history::upstox(&self.http, &self.base, id, range).await?;
            if misses_last_session(&days, now) {
                keep = ASK_AGAIN;
            }
        }
        self.days
            .lock()
            .expect("not poisoned")
            .insert(id.to_owned(), (Instant::now() + keep, days.clone()));
        Ok(days)
    }

    async fn read(&self, id: &str) -> Result<Option<Quote>, Error> {
        let now = Timestamp::now();
        let days = self.recent_days(id, now).await?;
        let settled = is_exchange(id) && days.last().is_some_and(|day| is_settled(day.date, now));
        let minutes = if settled {
            Vec::new()
        } else {
            minutes(&self.http, &self.base, id).await?
        };
        let fresh = quote(id, &days, &minutes, Timestamp::now());
        let mut last = self.last.lock().expect("not poisoned");
        // Never goes back to an earlier day.
        if let (Some(fresh), Some(known)) = (&fresh, last.get(id))
            && fresh.as_of.map(trading_day) < known.as_of.map(trading_day)
        {
            let fetched_at = fresh.fetched_at;
            return Ok(Some(Quote {
                fetched_at,
                ..known.clone()
            }));
        }
        if let Some(fresh) = &fresh {
            last.insert(id.to_owned(), fresh.clone());
        }
        Ok(fresh)
    }
}

#[async_trait]
impl PriceSource for UpstoxOpen {
    fn id(&self) -> SourceId {
        SourceId::UpstoxOpen
    }

    fn batch_size(&self) -> usize {
        10
    }

    fn limits(&self) -> &'static [(usize, Duration)] {
        LIMITS
    }

    async fn fetch(&self, ids: &[&str]) -> Result<HashMap<String, Quote>, Error> {
        each(ids, |id| async move { self.read(&id).await }).await
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Minute {
    pub at: Timestamp,
    open: f64,
    high: f64,
    low: f64,
    pub close: f64,
    volume: f64,
}

/// Today's prices, oldest first.
pub(crate) async fn minutes(http: &Client, base: &str, id: &str) -> Result<Vec<Minute>, Error> {
    let id = history::in_path(id);
    let response = http
        .get(format!(
            "{base}/v3/historical-candle/intraday/{id}/minutes/1"
        ))
        .header("Accept", "application/json")
        .send()
        .await?;
    let body: Body = check(response)?.json().await?;
    Ok(body
        .data
        .candles
        .into_iter()
        .rev()
        .filter_map(|(time, open, high, low, close, volume, _)| {
            Some(Minute {
                at: time.parse().ok()?,
                open,
                high,
                low,
                close,
                volume,
            })
        })
        .collect())
}

/// Foreign sessions run until about 02:45 in India, so that part belongs to the day before.
pub(crate) fn trading_day(at: Timestamp) -> Date {
    let shifted = at - SignedDuration::from_hours(3);
    shifted.to_zoned_datetime(india_time()).date()
}

fn is_exchange(id: &str) -> bool {
    id.split_once('|').is_some_and(|(segment, _)| {
        matches!(
            segment,
            "NSE_EQ" | "NSE_INDEX" | "NSE_FO" | "BSE_EQ" | "BSE_INDEX" | "BSE_FO"
        )
    })
}

fn is_settled(day: Date, now: Timestamp) -> bool {
    let (open, close) = Market::India.latest_session(now);
    close < now && trading_day(open) == day
}

/// From midnight on, a session is only in the daily prices, no longer in the minutes.
fn misses_last_session(days: &[Candle], now: Timestamp) -> bool {
    let (open, _) = Market::India.latest_session(now);
    let session = trading_day(open);
    session < now.to_zoned_datetime(india_time()).date()
        && days.last().is_none_or(|day| day.date < session)
}

/// Same rules as `upstoxQuote` in src/core/src/sources/upstox.js.
fn quote(id: &str, days: &[Candle], minutes: &[Minute], now: Timestamp) -> Option<Quote> {
    let exchange = is_exchange(id);
    let world = id.starts_with("GLOBAL_");
    let blank = Quote {
        price: 0.0,
        currency: match id {
            "GLOBAL_INDICATOR|USDINR" => Some(Currency::Inr),
            _ if id.starts_with("GLOBAL_INDEX") => None,
            _ if world => Some(Currency::Usd),
            _ => Some(Currency::Inr),
        },
        base: None,
        open: None,
        high: None,
        low: None,
        volume: None,
        source: SourceId::UpstoxOpen,
        as_of: None,
        daily: false,
        fetched_at: now,
    };
    let last = days.last();
    // A foreign market's holiday only repeats its last close.
    let still = world
        && last.is_some_and(|last| {
            let same = |m: &Minute| [m.open, m.high, m.low, m.close] == [last.close; 4];
            minutes.iter().all(same)
        });

    if let Some(latest) = minutes.last().filter(|_| !still) {
        let day = trading_day(latest.at);
        if last.is_none_or(|last| last.date <= day) {
            let today: Vec<_> = minutes
                .iter()
                .filter(|m| trading_day(m.at) == day)
                .collect();
            let before = days.iter().rev().find(|d| d.date < day);
            // Just after midnight in India the reply holds only the end of a foreign session.
            let whole = today[0].at.to_zoned_datetime(india_time()).hour() >= 3;
            // Upstox repeats the last price for minutes without a trade.
            let traded = today.iter().rev().find(|m| m.volume > 0.0);
            let end = (traded.map_or(latest.at, |m| m.at) + MINUTE).min(now);
            return Some(Quote {
                price: positive(Some(latest.close))?,
                base: positive(before.map(|d| d.close)),
                open: whole.then_some(today[0].open),
                high: whole.then(|| today.iter().map(|m| m.high).fold(f64::MIN, f64::max)),
                low: whole.then(|| today.iter().map(|m| m.low).fold(f64::MAX, f64::min)),
                volume: (!world).then(|| today.iter().map(|m| m.volume).sum::<f64>() as u64),
                as_of: match india_close(day) {
                    Some(close) if exchange => Some(end.min(close)),
                    _ => Some(end),
                },
                ..blank
            });
        }
    }
    let last = last?;
    let before = days.len().checked_sub(2).map(|i| days[i].close);
    Some(Quote {
        price: positive(Some(last.close))?,
        base: positive(before),
        open: last.open,
        high: last.high,
        low: last.low,
        volume: last.volume.filter(|_| !world),
        as_of: if exchange {
            india_close(last.date).map(|close| close.min(now))
        } else {
            super::start_of(last.date)
        },
        daily: !exchange,
        ..blank
    })
}

#[derive(Deserialize)]
struct Body {
    data: Candles,
}

#[derive(Deserialize)]
struct Candles {
    candles: Vec<(String, f64, f64, f64, f64, f64, f64)>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minute(at: &str, open: f64, close: f64) -> Minute {
        Minute {
            at: at.parse().unwrap(),
            open,
            high: open.max(close),
            low: open.min(close),
            close,
            volume: 10.0,
        }
    }

    fn day(date: &str, close: f64) -> Candle {
        Candle {
            volume: Some(5),
            ..Candle::close(date.parse().unwrap(), close)
        }
    }

    #[test]
    fn a_foreign_session_that_runs_past_midnight_keeps_its_own_day() {
        let days = [day("2026-12-30", 100.0)];
        let read = |minutes: &[Minute], now: &str| {
            quote("GLOBAL_INDEX|x", &days, minutes, now.parse().unwrap()).unwrap()
        };
        let early = read(
            &[
                minute("2027-01-01T00:00:00+05:30", 101.0, 101.0),
                minute("2027-01-01T01:59:00+05:30", 102.0, 102.0),
            ],
            "2027-01-01T09:00:00+05:30",
        );
        assert_eq!(
            (early.price, early.base, early.open),
            (102.0, Some(100.0), None)
        );
        let evening = read(
            &[
                minute("2026-12-31T01:00:00+05:30", 90.0, 90.0),
                minute("2026-12-31T19:01:00+05:30", 103.0, 103.0),
            ],
            "2026-12-31T19:02:00+05:30",
        );
        assert_eq!((evening.price, evening.low), (103.0, Some(103.0)));
    }

    #[test]
    fn a_session_missing_after_midnight_is_noticed() {
        let days = [day("2026-12-30", 100.0)];
        let misses = |now: &str| misses_last_session(&days, now.parse().unwrap());
        assert!(!misses("2026-12-31T23:59:00+05:30"));
        assert!(misses("2027-01-01T00:20:00+05:30"));
        assert!(!misses("2026-12-31T08:00:00+05:30"));
    }

    #[test]
    fn the_official_close_is_final_until_the_next_session() {
        let at = |text: &str| text.parse::<Timestamp>().unwrap();
        let day = at("2026-12-31T00:00:00Z")
            .to_zoned_datetime(jiff::tz::TimeZone::UTC)
            .date();
        assert!(is_settled(day, at("2026-12-31T20:00:00+05:30")));
        assert!(is_settled(day, at("2027-01-01T08:00:00+05:30")));
        assert!(!is_settled(day, at("2026-12-31T15:00:00+05:30")));
        assert!(!is_settled(day, at("2027-01-01T09:16:00+05:30")));
    }
}
