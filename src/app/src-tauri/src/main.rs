#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod alerts;
mod commands;
mod hub;
mod secrets;
mod store;
mod tray;
mod windows;

use std::{env, fs, pin::pin, time::Duration};

use hub::Hub;
use stockisticated_engine::Instrument;
use store::Store;
use tauri::{AppHandle, Emitter, Manager, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;
use windows::{hide_window, open_window, remember, restore};

const TICK: Duration = Duration::from_secs(2);
const IN_TRAY: &str = "--in-tray";

struct Tray(bool);

async fn watch(app: AppHandle) {
    let mut ticks = 0u32;
    loop {
        let (hub, store) = (app.state::<Hub>(), app.state::<Store>());
        let list: Vec<Instrument> = store.get("watchlist").unwrap_or_default();
        // Prices age even when nothing new arrives, so windows hear about it regularly.
        let mut refresh = pin!(hub.refresh(&list));
        let changed = loop {
            tokio::select! {
                changed = &mut refresh => break changed,
                // Shows what has arrived while a slow source keeps the rest waiting.
                () = tokio::time::sleep(TICK) => {
                    let _ = app.emit("readings", &hub.readings().await);
                }
            }
        };
        if let Some(widget) = app.get_webview_window("widget") {
            remember(&widget);
        }
        if changed || ticks.is_multiple_of(15) {
            let all = hub.readings().await;
            alerts::send(&app, &store, &list, &all);
            let _ = app.emit("readings", &all);
        }
        ticks = ticks.wrapping_add(1);
        tokio::time::sleep(TICK).await;
    }
}

fn main() {
    // Wayland doesn't let an app place its windows, so the popup and widget would open anywhere.
    #[cfg(target_os = "linux")]
    if env::var_os("GDK_BACKEND").is_none() {
        // SAFETY: no other thread is running yet.
        unsafe { env::set_var("GDK_BACKEND", "x11,wayland") };
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            open_window(app.clone(), "main")
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![IN_TRAY]),
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let cache = app.path().app_cache_dir()?;
            fs::create_dir_all(&data)?;
            fs::create_dir_all(&cache)?;
            app.manage(Store::open(&data.join("stockisticated.db"))?);
            app.manage(Hub::new(cache));
            // Windows runs a page's first calls while later windows are still being made,
            // so the state above has to exist before any window does.
            for config in &app.config().app.windows {
                WebviewWindowBuilder::from_config(app.handle(), config)?.build()?;
            }
            let tray = tray::build(app.handle());
            if let Err(e) = &tray {
                eprintln!("No system tray: {e}");
            }
            app.manage(Tray(tray.is_ok()));
            if tray.is_err() || !env::args().any(|arg| arg == IN_TRAY) {
                open_window(app.handle().clone(), "main");
            }
            if let Some(widget) = app.get_webview_window("widget") {
                restore(&widget);
            }
            tauri::async_runtime::spawn(watch(app.handle().clone()));
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "main" && !window.state::<Tray>().0 {
                    window.app_handle().exit(0);
                    return;
                }
                api.prevent_close();
                if let Some(window) = window.get_webview_window(window.label()) {
                    hide_window(window);
                }
            }
            WindowEvent::Focused(false) if window.label() == "popup" => {
                let _ = window.hide();
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::load,
            commands::save,
            commands::readings,
            commands::search,
            commands::candles,
            commands::minutes,
            commands::follow,
            commands::connected,
            commands::remembered,
            commands::connect,
            commands::disconnect,
            windows::open_window,
            windows::hide_window,
            commands::autostart
        ])
        .run(tauri::generate_context!())
        .expect("Stockisticated couldn't start");
}
