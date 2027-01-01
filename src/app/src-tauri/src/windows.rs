use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::store::Store;

#[tauri::command]
pub fn open_window(app: AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        if label == "popup"
            && let Some(main) = app.get_webview_window("main")
            && let (Ok(corner), Ok(around), Ok(size)) = (
                main.inner_position(),
                main.inner_size(),
                window.outer_size(),
            )
        {
            let x = corner.x + around.width as i32 - size.width as i32 - 24;
            let _ = window.set_position(PhysicalPosition::new(x, corner.y + 72));
        }
        show(&window);
        remember(&window);
    }
}

#[tauri::command]
pub fn hide_window(window: WebviewWindow) {
    let _ = window.hide();
    remember(&window);
}

#[derive(Serialize, Deserialize, Default, PartialEq)]
struct Place {
    open: bool,
    position: Option<PhysicalPosition<i32>>,
    size: Option<PhysicalSize<u32>>,
}

/// Saves whether the widget is open and where, for the next start.
pub fn remember(window: &WebviewWindow) {
    if window.label() != "widget" {
        return;
    }
    let store = window.state::<Store>();
    let old: Place = store.get("widget").unwrap_or_default();
    let now = if window.is_visible().unwrap_or(false) {
        Place {
            open: true,
            position: window.outer_position().ok(),
            size: window.inner_size().ok(),
        }
    } else {
        Place {
            open: false,
            ..store.get("widget").unwrap_or_default()
        }
    };
    if now != old {
        let _ = store.set("widget", &now);
    }
}

/// Puts the widget back where it was, unless that screen is gone.
pub fn restore(window: &WebviewWindow) {
    let place: Place = window.state::<Store>().get("widget").unwrap_or_default();
    if let Some(size) = place.size {
        let _ = window.set_size(size);
    }
    if let Some(at) = place.position {
        let screens = window.available_monitors().unwrap_or_default();
        let visible = screens.iter().any(|screen| {
            let (corner, size) = (screen.position(), screen.size());
            (corner.x..corner.x + size.width as i32 - 40).contains(&at.x)
                && (corner.y..corner.y + size.height as i32 - 40).contains(&at.y)
        });
        if visible {
            let _ = window.set_position(at);
        }
    }
    if place.open {
        let _ = window.show();
    }
}

fn show(window: &WebviewWindow) {
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

pub fn toggle(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show(&window);
        }
        remember(&window);
    }
}
