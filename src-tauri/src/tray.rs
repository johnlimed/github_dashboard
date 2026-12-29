//! The icon in the menu bar or tray: how things are while the window is closed.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Wry};

use crate::show_window;

pub struct Tray {
    icon: TrayIcon,
    status: MenuItem<Wry>,
}

impl Tray {
    pub fn new(app: &AppHandle) -> tauri::Result<Self> {
        let status = MenuItem::with_id(app, "status", "Loading…", false, None::<&str>)?;
        let open = MenuItem::with_id(app, "open", "Open Runboard", true, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", "Quit Runboard", true, None::<&str>)?;
        let line = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(app, &[&status, &line, &open, &quit])?;
        let builder = TrayIconBuilder::new();
        // macOS colours a plain shape to suit the menu bar. The others show the icon as it is.
        #[cfg(target_os = "macos")]
        let builder = builder.icon_templated(tauri::include_image!("icons/tray.png"));
        #[cfg(not(target_os = "macos"))]
        let builder = builder.icon(tauri::include_image!("icons/32x32.png"));
        let icon = builder
            .tooltip("Runboard")
            .menu(&menu)
            .on_menu_event(|app, event| match event.id.as_ref() {
                "open" => show_window(app),
                "quit" => app.exit(0),
                _ => {}
            })
            .build(app)?;
        Ok(Self { icon, status })
    }

    pub fn show(&self, text: &str, failing: u32) -> tauri::Result<()> {
        self.status.set_text(text)?;
        self.icon.set_tooltip(Some(format!("Runboard: {text}")))?;
        // Windows has no text beside its tray icons; the tooltip says it there.
        self.icon
            .set_title(Some(if failing > 0 { failing.to_string() } else { String::new() }))
    }
}
