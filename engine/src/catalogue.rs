use std::{collections::BTreeMap, io::BufReader};

use flate2::read::GzDecoder;
use reqwest::Client;
use serde::Deserialize;

use crate::{Error, Instrument, Segment, SourceId};

pub const NSE: &str = "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz";
pub const BSE: &str = "https://assets.upstox.com/market-quote/instruments/exchange/BSE.json.gz";

/// Upstox publishes these lists daily, without a login.
pub async fn download(http: &Client, url: &str) -> Result<Vec<Instrument>, Error> {
    let response = http.get(url).send().await?;
    if !response.status().is_success() {
        return Err(Error::Failed(response.status().to_string()));
    }
    parse(&response.bytes().await?)
}

pub fn parse(gzipped: &[u8]) -> Result<Vec<Instrument>, Error> {
    let rows: Vec<Row> = serde_json::from_reader(BufReader::new(GzDecoder::new(gzipped)))
        .map_err(|_| Error::Failed("unreadable instrument list".into()))?;
    Ok(rows.into_iter().filter_map(Row::into_instrument).collect())
}

#[derive(Deserialize)]
struct Row {
    segment: String,
    instrument_key: String,
    exchange_token: String,
    trading_symbol: String,
    #[serde(default)]
    name: String,
    isin: Option<String>,
}

impl Row {
    fn into_instrument(self) -> Option<Instrument> {
        let token = &self.exchange_token;
        let (segment, angel_one) = match self.segment.as_str() {
            "NSE_EQ" => (Segment::NseEquity, Some(format!("NSE:{token}"))),
            "BSE_EQ" => (Segment::BseEquity, Some(format!("BSE:{token}"))),
            "NSE_FO" => (Segment::NseDerivative, Some(format!("NFO:{token}"))),
            "BSE_FO" => (Segment::BseDerivative, Some(format!("BFO:{token}"))),
            "NSE_INDEX" => (Segment::NseIndex, Some(format!("NSE:999{token}"))),
            // Angel One numbers BSE indices its own way.
            "BSE_INDEX" => {
                let id = match self.trading_symbol.as_str() {
                    "SENSEX" => Some("BSE:99919000".to_owned()),
                    "BANKEX" => Some("BSE:99919012".to_owned()),
                    _ => None,
                };
                (Segment::BseIndex, id)
            }
            _ => return None,
        };
        let mut ids = BTreeMap::from([(SourceId::Upstox, self.instrument_key)]);
        ids.extend(angel_one.map(|id| (SourceId::AngelOne, id)));
        Some(Instrument {
            segment,
            symbol: self.trading_symbol,
            name: self.name,
            isin: self.isin,
            ids,
        })
    }
}
