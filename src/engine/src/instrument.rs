use std::collections::BTreeMap;

use jiff::civil::Date;
use serde::{Deserialize, Serialize};

use crate::{Market, SourceId};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Segment {
    NseEquity,
    NseIndex,
    NseDerivative,
    BseEquity,
    BseIndex,
    BseDerivative,
    UsEquity,
    Bond,
    Commodity,
    WorldIndex,
    WorldCommodity,
    Currency,
    Fund,
    Yield,
    Crypto,
    Metal,
}

impl Segment {
    pub fn market(self) -> Market {
        match self {
            Self::Crypto => Market::Crypto,
            Self::Metal => Market::Metals,
            Self::UsEquity => Market::UnitedStates,
            Self::NseEquity
            | Self::NseIndex
            | Self::NseDerivative
            | Self::BseEquity
            | Self::BseIndex
            | Self::BseDerivative => Market::India,
            _ => Market::Published,
        }
    }

    /// What one price buys, where it isn't a single share, coin or contract.
    pub fn unit(self) -> Option<&'static str> {
        (self == Self::Metal).then_some("troy ounce")
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Instrument {
    pub segment: Segment,
    pub symbol: String,
    pub name: String,
    pub isin: Option<String>,
    pub ids: BTreeMap<SourceId, String>,
    /// Last trading day of a contract.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expiry: Option<Date>,
}

impl Instrument {
    pub fn id(&self, source: SourceId) -> Option<&str> {
        self.ids.get(&source.id_key()).map(String::as_str)
    }
}
