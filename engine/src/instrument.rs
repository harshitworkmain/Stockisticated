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
}

impl Segment {
    pub fn market(self) -> Market {
        Market::India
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
