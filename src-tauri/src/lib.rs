mod api;
mod auth;
mod error;
mod store;
mod tray;

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_opener::OpenerExt;

use api::Answer;
use auth::Auth;
use error::Error;
use store::SystemStore;
use tray::Tray;

/// Runboard's registration on GitHub. Both values are public.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GitHubApp {
    client_id: String,
    slug: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Session {
    signed_in: bool,
}

#[derive(Serialize)]
struct SignInCode {
    code: String,
}

#[tauri::command]
async fn session(auth: State<'_, Auth>) -> Result<Session, Error> {
    Ok(Session {
        signed_in: auth.signed_in().await,
    })
}

#[tauri::command]
async fn start_sign_in(auth: State<'_, Auth>) -> Result<SignInCode, Error> {
    Ok(SignInCode { code: auth.start().await? })
}

#[tauri::command]
async fn finish_sign_in(app: AppHandle, auth: State<'_, Auth>) -> Result<(), Error> {
    auth.finish().await?;
    show_window(&app);
    Ok(())
}

#[tauri::command]
fn cancel_sign_in(auth: State<'_, Auth>) {
    auth.cancel();
}

#[tauri::command]
async fn sign_out(auth: State<'_, Auth>) -> Result<(), Error> {
    auth.sign_out().await;
    Ok(())
}

#[tauri::command]
async fn github_get(http: State<'_, reqwest::Client>, auth: State<'_, Auth>, path: String, etag: Option<String>) -> Result<Answer, Error> {
    let token = auth.token().await?;
    api::get(&http, &token, &path, etag).await
}

fn is_github_link(url: &str) -> bool {
    url.starts_with("https://github.com/")
}

#[tauri::command]
fn open_link(app: AppHandle, url: &str) -> Result<(), Error> {
    if !is_github_link(url) {
        return Err(Error::github("Runboard only opens links to GitHub."));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| Error::github("The browser could not be opened."))
}

#[tauri::command]
fn choose_repos(app: AppHandle, github_app: State<'_, GitHubApp>) -> Result<(), Error> {
    open_link(app, &format!("https://github.com/apps/{}/installations/new", github_app.slug))
}

#[tauri::command]
fn show_status(tray: State<'_, Tray>, text: &str, failing: u32) {
    if let Err(error) = tray.show(text, failing) {
        eprintln!("The tray icon could not be updated: {error}");
    }
}

pub(crate) fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Otherwise macOS slows the checks down once the window is closed. The Mac itself can still sleep.
#[cfg(target_os = "macos")]
fn keep_checking() {
    use objc2_foundation::{NSActivityOptions, NSProcessInfo, ns_string};
    let reason = ns_string!("Checking GitHub every minute");
    let activity =
        NSProcessInfo::processInfo().beginActivityWithOptions_reason(NSActivityOptions::UserInitiatedAllowingIdleSystemSleep, reason);
    // For as long as Runboard is open.
    std::mem::forget(activity);
}

pub fn run() {
    let github_app: GitHubApp = serde_json::from_str(include_str!("../github-app.json")).expect("github-app.json is valid");
    let http = reqwest::Client::builder()
        .user_agent("runboard")
        .timeout(Duration::from_secs(20))
        .build()
        .expect("the HTTP client starts");
    let auth = Auth::new(http.clone(), "https://github.com", &github_app.client_id, Box::new(SystemStore));

    tauri::Builder::default()
        // First, so opening Runboard twice shows the window that is already there.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_opener::init())
        .manage(http)
        .manage(auth)
        .manage(github_app)
        .setup(|app| {
            app.manage(Tray::new(app.handle())?);
            #[cfg(target_os = "macos")]
            keep_checking();
            Ok(())
        })
        // Closing the window leaves the icon in the menu bar or tray.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            session,
            start_sign_in,
            finish_sign_in,
            cancel_sign_in,
            sign_out,
            github_get,
            open_link,
            choose_repos,
            show_status
        ])
        .build(tauri::generate_context!())
        .expect("Runboard starts")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_window(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::is_github_link;

    #[test]
    fn only_links_to_github_are_opened() {
        assert!(is_github_link("https://github.com/sam/reef"));
        for url in [
            "https://github.com.evil.example/",
            "http://github.com/",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ] {
            assert!(!is_github_link(url), "{url}");
        }
    }
}
