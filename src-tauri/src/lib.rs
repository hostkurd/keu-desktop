/// The KEU staff app: a window that shows the React screens (../src). All data
/// comes from the KEU API over HTTPS; requests go through tauri-plugin-http so
/// the server needs no CORS settings. The app holds no database or S3 keys.
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::State;
use tauri_plugin_dialog::DialogExt;

/// Files saved through save_export in this session: the only paths the
/// screens may open or show.
#[derive(Default)]
struct Saved(Mutex<HashSet<String>>);

fn check_saved(saved: &State<Saved>, path: &str) -> Result<(), String> {
    if saved.0.lock().map_err(|e| e.to_string())?.contains(path) {
        Ok(())
    } else {
        Err("not a file saved by this app".into())
    }
}

/// Ask where to save an export (Windows "Save as"), then write it there.
/// The path comes from the dialog only, so the screens cannot write anywhere
/// else. Returns the saved path, or None when the person cancels.
#[tauri::command]
async fn save_export(app: tauri::AppHandle, saved: State<'_, Saved>, file_name: String, filter_name: String, extension: String, contents: String) -> Result<Option<String>, String> {
    let Some(picked) = app
        .dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter(&filter_name, &[extension.as_str()])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path: PathBuf = picked.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, contents).map_err(|e| e.to_string())?;
    let path = path.to_string_lossy().into_owned();
    saved.0.lock().map_err(|e| e.to_string())?.insert(path.clone());
    Ok(Some(path))
}

/// Open the folder of a saved export with the file selected.
#[tauri::command]
fn show_in_folder(saved: State<Saved>, path: String) -> Result<(), String> {
    check_saved(&saved, &path)?;
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

/// Open a saved export in its default program (Excel for .csv).
#[tauri::command]
fn open_file(app: tauri::AppHandle, saved: State<Saved>, path: String) -> Result<(), String> {
    check_saved(&saved, &path)?;
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_path(path, None::<&str>).map_err(|e| e.to_string())
}

/// Open a signed document link (https only) in the default browser.
#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if !url.starts_with("https://") {
        return Err("only https links".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Saved::default())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_export, show_in_folder, open_file, open_url])
        .run(tauri::generate_context!())
        .expect("error while running the KEU app");
}
