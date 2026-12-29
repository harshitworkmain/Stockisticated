use jiff::{SignedDuration, Timestamp, civil::Date};
use serde::Serialize;

use crate::{Market, SourceId};

const MAX_FETCH_AGE: SignedDuration = SignedDuration::from_secs(90);
const MAX_TRADE_AGE: SignedDuration = SignedDuration::from_mins(15);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Quote {
    pub price: f64,
    pub prev_close: Option<f64>,
    pub open: Option<f64>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub volume: Option<u64>,
    pub source: SourceId,
    /// When the exchange produced the price. `None` if the source didn't say.
    pub as_of: Option<Timestamp>,
    pub fetched_at: Timestamp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Freshness {
    Live,
    /// Final price of the last session.
    Closed,
    Stale,
    Unknown,
}

impl Quote {
    pub fn change(&self) -> Option<f64> {
        self.prev_close.map(|prev| self.price - prev)
    }

    pub fn change_percent(&self) -> Option<f64> {
        self.prev_close
            .map(|prev| (self.price - prev) / prev * 100.0)
    }

    pub fn freshness(&self, market: Market, now: Timestamp, holidays: &[Date]) -> Freshness {
        let Some(as_of) = self.as_of else {
            return Freshness::Unknown;
        };
        let Some((open, close)) = market.latest_session(now, holidays) else {
            return Freshness::Unknown;
        };
        if as_of < open {
            return Freshness::Stale;
        }
        if now >= close {
            return if self.fetched_at >= close {
                Freshness::Closed
            } else {
                Freshness::Stale
            };
        }
        let fresh = now.duration_since(self.fetched_at) <= MAX_FETCH_AGE
            && now.duration_since(as_of) <= MAX_TRADE_AGE;
        if fresh {
            Freshness::Live
        } else {
            Freshness::Stale
        }
    }
}
