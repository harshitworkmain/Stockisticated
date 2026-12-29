use jiff::{SignedDuration, Timestamp};
use serde::Serialize;

use crate::{Market, SourceId};

const MAX_TRADE_AGE: SignedDuration = SignedDuration::from_mins(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Currency {
    Inr,
    Usd,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Quote {
    pub price: f64,
    pub currency: Currency,
    /// What the change is measured from: the previous close, or 24 hours ago for crypto.
    pub base: Option<f64>,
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
        self.base.map(|base| self.price - base)
    }

    pub fn change_percent(&self) -> Option<f64> {
        self.base.map(|base| (self.price - base) / base * 100.0)
    }

    pub fn freshness(&self, market: Market, now: Timestamp) -> Freshness {
        let Some(as_of) = self.as_of else {
            return Freshness::Unknown;
        };
        let (open, close) = market.latest_session(now);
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
        let fresh = now.duration_since(self.fetched_at).unsigned_abs()
            <= self.source.poll_every() * 3
            && now.duration_since(as_of) <= MAX_TRADE_AGE;
        if fresh {
            Freshness::Live
        } else {
            Freshness::Stale
        }
    }
}
