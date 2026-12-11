/// The KEU staff app: a window that shows the React screens (../src). All data
/// comes from the KEU API over HTTPS; requests go through tauri-plugin-http so
/// the server needs no CORS settings. The app holds no database or S3 keys.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("error while running the KEU app");
}
