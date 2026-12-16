//! App updates (tauri-plugin-updater). The screens ask the KEU API whether a
//! newer version exists (GET /app/update/windows/x86_64/{version}); when one
//! does, `update_download` downloads the signed setup from Cloudflare R2 in the
//! background and keeps it here, and `update_install` runs it: the app closes,
//! the setup installs quietly (/P /UPDATE) and, unless KEU was being closed,
//! opens the app again (/R).
//!
//! Every setup is checked against the public key in tauri.conf.json
//! (plugins.updater.pubkey). While that key is empty (no signing key yet),
//! `update_supported` answers false and the screens offer the setup's
//! download link instead.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The downloaded update, waiting for "Restart now" or for KEU to close.
#[derive(Default)]
pub struct Pending(Mutex<Option<(Update, Vec<u8>)>>);

fn has_key(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .is_some_and(|k| !k.trim().is_empty())
}

/// Whether this build can install updates by itself (signed updates).
#[tauri::command]
pub fn update_supported(app: AppHandle) -> bool {
    has_key(&app) && cfg!(windows)
}

/// Download the update the server offers at `url` (the full /app/update/...
/// address). Emits "update-progress" { done, total } while downloading.
/// Returns the downloaded version, or None when the server has no update.
#[tauri::command]
pub async fn update_download(app: AppHandle, pending: State<'_, Pending>, url: String) -> Result<Option<String>, String> {
    if !has_key(&app) {
        return Err("updates are not signed yet".into());
    }
    if let Some((update, _)) = pending.0.lock().map_err(|e| e.to_string())?.as_ref() {
        return Ok(Some(update.version.clone()));
    }
    let endpoint = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let mut done: u64 = 0;
    let progress = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                done += chunk as u64;
                let _ = progress.emit("update-progress", serde_json::json!({ "done": done, "total": total }));
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    let version = update.version.clone();
    *pending.0.lock().map_err(|e| e.to_string())? = Some((update, bytes));
    Ok(Some(version))
}

/// Install the downloaded update now. KEU closes and the setup opens it again
/// when it is done (`restart`), or stays closed (KEU was being closed).
#[tauri::command]
pub fn update_install(pending: State<'_, Pending>, restart: bool) -> Result<(), String> {
    let taken = pending.0.lock().map_err(|e| e.to_string())?.take();
    let Some((update, bytes)) = taken else {
        return Err("no update has been downloaded".into());
    };
    update.restart_after_install(restart).install(bytes).map_err(|e| e.to_string())
}

/// Called when the main window closes: a downloaded update ("Later") is
/// installed now, without opening KEU again.
pub fn install_on_exit(app: &AppHandle) {
    let Some(pending) = app.try_state::<Pending>() else { return };
    let Ok(mut slot) = pending.0.lock() else { return };
    if let Some((update, bytes)) = slot.take() {
        let _ = update.restart_after_install(false).install(bytes);
    }
}
