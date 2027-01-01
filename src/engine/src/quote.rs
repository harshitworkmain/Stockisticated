use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};

use crate::{Market, SourceId};

const MAX_TRADE_AGE: SignedDuration = SignedDuration::from_mins(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Currency {
    Inr,
    Usd,
}

impl Currency {
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::Inr => "inr",
            Self::Usd => "usd",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Quote {
    pub price: f64,
    /// `None` for index levels abroad and for yields.
    pub currency: Option<Currency>,
    /// What the change is measured from: the previous close, or 24 hours ago for crypto.
    pub base: Option<f64>,
    pub open: Option<f64>,
    pub high: Option<f64>,
    pub low: Option<f64>,
    pub volume: Option<u64>,
    pub source: SourceId,
    /// When the exchange produced the price. `None` if the source didn't say.
    pub as_of: Option<Timestamp>,
    /// Published once a day, so only the date of `as_of` counts.
    pub daily: bool,
    pub fetched_at: Timestamp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Freshness {
    Live,
    /// Final price of the last session.
    Closed,
    /// The newest value of a source without fixed hours.
    Latest,
    Stale,
    Unknown,
}

impl Quote {
    pub(crate) fn new(price: f64, currency: Option<Currency>, source: SourceId) -> Self {
        Self {
            price,
            currency,
            base: None,
            open: None,
            high: None,
            low: None,
            volume: None,
            source,
            as_of: None,
            daily: false,
            fetched_at: Timestamp::now(),
        }
    }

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
        let poll = self.source.poll_every();
        let recent = now.duration_since(self.fetched_at).unsigned_abs() <= poll * 3;
        let max_age = MAX_TRADE_AGE.max(SignedDuration::from_secs(poll.as_secs() as i64 + 600));
        let trading = !self.daily && now.duration_since(as_of) <= max_age;
        if self.daily || market == Market::Published {
            return match (recent, trading) {
                (false, _) => Freshness::Stale,
                (true, true) => Freshness::Live,
                (true, false) => Freshness::Latest,
            };
        }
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
        if recent && trading {
            Freshness::Live
        } else {
            Freshness::Stale
        }
    }
}
