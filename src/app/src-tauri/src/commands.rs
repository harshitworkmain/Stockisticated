use std::collections::HashMap;

use serde_json::Value;
use stockisticated_engine::{Candle, Instrument, Point, Segment, SourceId};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_autostart::ManagerExt;

use crate::hub::{Hub, Login, Reading};
use crate::store::Store;

#[tauri::command]
pub fn load(store: State<Store>, key: &str) -> Option<Value> {
    store.get(key)
}

#[tauri::command]
pub fn save(app: AppHandle, store: State<Store>, key: &str, value: Value) -> Result<(), String> {
    store.set(key, &value)?;
    app.emit("setting", (key, value)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn readings(hub: State<'_, Hub>) -> Result<HashMap<String, Reading>, ()> {
    Ok(hub.readings().await)
}

#[tauri::command]
pub async fn search(
    hub: State<'_, Hub>,
    query: &str,
    segments: Option<Vec<Segment>>,
) -> Result<Vec<Instrument>, String> {
    hub.search(query, segments.as_deref()).await
}

#[tauri::command]
pub async fn candles(
    hub: State<'_, Hub>,
    instrument: Instrument,
) -> Result<Vec<Candle>, &'static str> {
    hub.history(&instrument).await
}

#[tauri::command]
pub async fn minutes(
    hub: State<'_, Hub>,
    instrument: Instrument,
) -> Result<Vec<Point>, &'static str> {
    hub.minutes(&instrument).await
}

#[tauri::command]
pub async fn follow(hub: State<'_, Hub>, instruments: Vec<Instrument>) -> Result<(), ()> {
    hub.follow(instruments).await;
    Ok(())
}

#[tauri::command]
pub async fn connected(hub: State<'_, Hub>) -> Result<Vec<SourceId>, ()> {
    Ok(hub.connected().await)
}

#[tauri::command]
pub fn remembered(hub: State<Hub>) -> Option<String> {
    hub.remembered()
}

#[tauri::command]
pub async fn connect(hub: State<'_, Hub>, login: Login) -> Result<(), String> {
    hub.connect(login).await
}

#[tauri::command]
pub async fn disconnect(hub: State<'_, Hub>, source: SourceId) -> Result<(), String> {
    hub.disconnect(source).await
}

/// Whether the app starts when the person signs in to the computer. Changes it first when asked to.
#[tauri::command]
pub fn autostart(app: AppHandle, on: Option<bool>) -> Result<bool, String> {
    let launcher = app.autolaunch();
    match on {
        Some(true) => launcher.enable(),
        Some(false) => launcher.disable(),
        None => Ok(()),
    }
    .and_then(|()| launcher.is_enabled())
    .map_err(|e| e.to_string())
}
