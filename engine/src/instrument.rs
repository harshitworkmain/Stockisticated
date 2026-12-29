use std::collections::BTreeMap;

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
    Crypto,
    Metal,
}

impl Segment {
    pub fn market(self) -> Market {
        match self {
            Self::Crypto => Market::Crypto,
            Self::Metal => Market::Metals,
            _ => Market::India,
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
}

impl Instrument {
    pub fn id(&self, source: SourceId) -> Option<&str> {
        self.ids.get(&source).map(String::as_str)
    }
}
