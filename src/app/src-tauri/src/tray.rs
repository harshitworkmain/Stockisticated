use tauri::{
    AppHandle, Manager, PhysicalPosition,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::windows::{open_window, toggle};

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let item = |id, text| MenuItem::with_id(app, id, text, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[
            &item("main", "Open Stockisticated")?,
            &item("popup", "Quick prices")?,
            &item("widget", "Desktop widget")?,
            &item("quit", "Quit")?,
        ],
    )?;
    TrayIconBuilder::new()
        .icon(app.default_window_icon().expect("bundled icon").clone())
        .tooltip("Stockisticated")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "quit" => app.exit(0),
            "main" => open_window(app.clone(), "main"),
            label => toggle(app, label),
        })
        // Linux trays only report menu clicks, so the popup is in the menu too.
        .on_tray_icon_event(|tray, event| {
            let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                position,
                ..
            } = event
            else {
                return;
            };
            let app = tray.app_handle();
            if let Some(popup) = app.get_webview_window("popup")
                && let Ok(size) = popup.outer_size()
            {
                let x = position.x - f64::from(size.width) / 2.0;
                let y = position.y - f64::from(size.height) - 16.0;
                let y = if y < 0.0 { position.y + 16.0 } else { y };
                let _ = popup.set_position(PhysicalPosition::new(x, y));
            }
            toggle(app, "popup");
        })
        .build(app)?;
    Ok(())
}
