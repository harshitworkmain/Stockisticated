use std::collections::HashMap;

use serde_json::Value;
use stockisticated_engine::{Freshness, Instrument};
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

use crate::hub::{Reading, key_of};
use crate::store::Store;

const DEFAULT_ALERT: f64 = 3.0;

/// Tells the person once a day about each company that moved past their limit.
pub fn send(app: &AppHandle, store: &Store, list: &[Instrument], all: &HashMap<String, Reading>) {
    let limit = match store.get::<Value>("alert") {
        None => DEFAULT_ALERT,
        Some(value) => match value.as_f64() {
            Some(limit) => limit,
            None => return,
        },
    };
    let mut sent: HashMap<String, String> = store.get("alerts_sent").unwrap_or_default();
    let mut changed = false;
    for instrument in list {
        let Some(key) = key_of(instrument) else {
            continue;
        };
        let Some(reading) = all.get(key) else {
            continue;
        };
        let (Some(quote), Some(Freshness::Live)) = (&reading.quote, reading.freshness) else {
            continue;
        };
        let (Some(change), Some(as_of)) = (quote.change_percent(), quote.as_of) else {
            continue;
        };
        let day = as_of.to_string()[..10].to_owned();
        if change.abs() < limit || sent.get(key) == Some(&day) {
            continue;
        }
        let way = if change < 0.0 { "down" } else { "up" };
        let _ = app
            .notification()
            .builder()
            .title(format!(
                "{} is {way} {:.1}%",
                instrument.symbol,
                change.abs()
            ))
            .body("Open Stockisticated to see how that compares with a usual day.")
            .show();
        sent.insert(key.to_owned(), day);
        changed = true;
    }
    if changed {
        let _ = store.set("alerts_sent", &sent);
    }
}
