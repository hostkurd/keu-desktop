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

/// Download a signed document link (https) to a place the person picks in a
/// "Save as" dialog. Returns the saved path, or None when they cancel.
#[tauri::command]
async fn save_url(app: tauri::AppHandle, saved: State<'_, Saved>, url: String, file_name: String) -> Result<Option<String>, String> {
    if !url.starts_with("https://") {
        return Err("only https links".into());
    }
    let Some(picked) = app.dialog().file().set_file_name(&file_name).blocking_save_file() else {
        return Ok(None);
    };
    let path: PathBuf = picked.into_path().map_err(|e| e.to_string())?;
    download_to(&url, &path).await?;
    let path = path.to_string_lossy().into_owned();
    saved.0.lock().map_err(|e| e.to_string())?.insert(path.clone());
    Ok(Some(path))
}

/// Download several documents into one folder the person picks. A name that
/// is already there gets " (2)", " (3)"... Returns the folder, or None.
#[tauri::command]
async fn save_urls(app: tauri::AppHandle, saved: State<'_, Saved>, files: Vec<(String, String)>) -> Result<Option<String>, String> {
    if files.iter().any(|(url, _)| !url.starts_with("https://")) {
        return Err("only https links".into());
    }
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let folder: PathBuf = picked.into_path().map_err(|e| e.to_string())?;
    let mut last = None;
    for (url, name) in files {
        let clean: String = name.chars().map(|c| if r#"\/:*?"<>|"#.contains(c) || c.is_control() { '_' } else { c }).collect();
        let mut path = folder.join(&clean);
        let mut n = 2;
        while path.exists() {
            let stem = std::path::Path::new(&clean).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let ext = std::path::Path::new(&clean).extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
            path = folder.join(format!("{stem} ({n}){ext}"));
            n += 1;
        }
        download_to(&url, &path).await?;
        last = Some(path.to_string_lossy().into_owned());
    }
    if let Some(p) = last {
        saved.0.lock().map_err(|e| e.to_string())?.insert(p);
    }
    Ok(Some(folder.to_string_lossy().into_owned()))
}

async fn download_to(url: &str, path: &std::path::Path) -> Result<(), String> {
    let response = tauri_plugin_http::reqwest::get(url).await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("download failed ({})", response.status()));
    }
    let bytes = response.bytes().await.map_err(|e| e.to_string())?;
    std::fs::write(path, &bytes).map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Scanner {
    id: String,
    name: String,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScanOptions {
    scanner_id: String,
    /// "feeder" or "glass".
    source: String,
    /// "color", "gray" or "bw".
    color: String,
    dpi: u32,
    both_sides: bool,
}

/// Windows Image Acquisition (WIA), the scanner interface built into Windows:
/// works with the drivers office scanners install. Runs PowerShell; the
/// options reach the script as environment variables, never as script text.
#[cfg(windows)]
fn powershell(script: &str, env: &[(&str, String)]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]).creation_flags(CREATE_NO_WINDOW);
    for (k, v) in env {
        cmd.env(k, v);
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() { "the scanner did not answer".into() } else { err });
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

#[cfg(not(windows))]
fn powershell(_script: &str, _env: &[(&str, String)]) -> Result<String, String> {
    Err("scanning works on Windows only".into())
}

const LIST_SCANNERS: &str = r#"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$dm = New-Object -ComObject WIA.DeviceManager
$list = @()
for ($i = 1; $i -le $dm.DeviceInfos.Count; $i++) {
  $d = $dm.DeviceInfos.Item($i)
  if ($d.Type -eq 1) { $list += [pscustomobject]@{ id = $d.DeviceID; name = $d.Properties.Item('Name').Value } }
}
ConvertTo-Json -InputObject @($list) -Compress
"#;

/// Scans every page in the feeder (or one page from the glass) as JPEG files
/// in a new temp folder and prints their paths as JSON.
const SCAN: &str = r#"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
function Set-Prop($props, [int]$id, $value) { foreach ($p in $props) { if ($p.PropertyID -eq $id) { $p.Value = $value; return } } }
$dm = New-Object -ComObject WIA.DeviceManager
$info = $null
for ($i = 1; $i -le $dm.DeviceInfos.Count; $i++) { if ($dm.DeviceInfos.Item($i).DeviceID -eq $env:KEU_SCANNER) { $info = $dm.DeviceInfos.Item($i) } }
if ($null -eq $info) { throw 'The scanner was not found. Is it switched on?' }
$dev = $info.Connect()
$feeder = $env:KEU_SOURCE -eq 'feeder'
# 3088 = document handling select: 1 feeder, 2 glass, 4 both sides.
if ($feeder) { $handling = 1; if ($env:KEU_DUPLEX -eq '1') { $handling = 5 } } else { $handling = 2 }
try { Set-Prop $dev.Properties 3088 $handling } catch {}
try { Set-Prop $dev.Properties 3096 1 } catch {}
$item = $dev.Items.Item(1)
# 6146 = colour: 1 colour, 2 grey, 4 black and white. 6147/6148 = dpi.
$intent = @{ color = 1; gray = 2; bw = 4 }[$env:KEU_COLOR]
Set-Prop $item.Properties 6146 $intent
Set-Prop $item.Properties 6147 ([int]$env:KEU_DPI)
Set-Prop $item.Properties 6148 ([int]$env:KEU_DPI)
$dir = Join-Path $env:TEMP ('keu-scan-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
$jpeg = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'
$files = @()
while ($true) {
  try { $img = $item.Transfer($jpeg) }
  catch {
    # 0x80210003: the feeder is empty (after the last page).
    if ($files.Count -gt 0 -and $_.Exception.HResult -eq -2145320957) { break }
    if ($_.Exception.HResult -eq -2145320957) { throw 'The feeder is empty. Put the pages in and try again.' }
    throw
  }
  $path = Join-Path $dir ('page-' + ($files.Count + 1) + '.jpg')
  $img.SaveFile($path)
  $files += $path
  if (-not $feeder) { break }
}
ConvertTo-Json -InputObject @($files) -Compress
"#;

/// The scanners on this computer (WIA).
#[tauri::command]
async fn list_scanners() -> Result<Vec<Scanner>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let out = powershell(LIST_SCANNERS, &[])?;
        if out.is_empty() {
            return Ok(vec![]);
        }
        serde_json::from_str::<Vec<Scanner>>(&out).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Scan pages and return them as JPEG bytes (base64), in order. The temp
/// files are removed afterwards.
#[tauri::command]
async fn scan_pages(options: ScanOptions) -> Result<Vec<String>, String> {
    use base64::Engine;
    if !matches!(options.source.as_str(), "feeder" | "glass") || !matches!(options.color.as_str(), "color" | "gray" | "bw") || !(75..=600).contains(&options.dpi) {
        return Err("bad scan options".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let env = [
            ("KEU_SCANNER", options.scanner_id.clone()),
            ("KEU_SOURCE", options.source.clone()),
            ("KEU_COLOR", options.color.clone()),
            ("KEU_DPI", options.dpi.to_string()),
            ("KEU_DUPLEX", if options.both_sides { "1".into() } else { "0".into() }),
        ];
        let out = powershell(SCAN, &env)?;
        let paths: Vec<String> = serde_json::from_str(&out).map_err(|e| e.to_string())?;
        let mut pages = Vec::new();
        for path in &paths {
            let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
            pages.push(base64::engine::general_purpose::STANDARD.encode(bytes));
        }
        if let Some(dir) = paths.first().and_then(|p| std::path::Path::new(p).parent()) {
            let _ = std::fs::remove_dir_all(dir);
        }
        Ok(pages)
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ---- Dialog windows ------------------------------------------------------ */

/// Modal dialog windows and the window they block, so closing one enables its owner again.
static DIALOG_OWNERS: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

fn is_dialog_label(label: &str) -> bool {
    label.strip_prefix("pop-").is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
}

/// A dialog opened as its own window (window.open('/popout.html?…') from the app).
/// The window stays linked to the main window, whose code draws the dialog into it,
/// so it shares the sign-in and data. Like a Windows form: a modal dialog is owned by
/// the window it came from, has no taskbar button and disables that window until it
/// closes; a modeless one (big managers) is a normal window. Any other address is refused.
fn dialog_window(app: &tauri::AppHandle, url: tauri::Url, features: tauri::webview::NewWindowFeatures) -> tauri::webview::NewWindowResponse<tauri::Wry> {
    use tauri::Manager;
    let deny = tauri::webview::NewWindowResponse::Deny;
    let own_host = matches!(url.host_str(), Some("tauri.localhost" | "localhost" | "127.0.0.1"));
    if !own_host || url.path() != "/popout.html" {
        return deny;
    }
    let q: std::collections::HashMap<String, String> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let flag = |k: &str| q.get(k).is_some_and(|v| v == "1");
    let Some(label) = q.get("label").filter(|l| is_dialog_label(l)).cloned() else { return deny };
    if app.get_webview_window(&label).is_some() {
        return deny;
    }
    let owner = q.get("owner").filter(|o| *o == "main" || is_dialog_label(o)).and_then(|o| app.get_webview_window(o));
    let modal = flag("modal");
    // The window must start empty (about:blank): WebView2 then loads the page itself and keeps
    // the link to the main window. A window that already loaded a page cannot be linked, and nothing opens.
    let blank = tauri::WebviewUrl::External("about:blank".parse().expect("about:blank"));
    let mut builder = tauri::WebviewWindowBuilder::new(app, label.clone(), blank)
        .window_features(features)
        .title(q.get("title").map(String::as_str).unwrap_or("KEU"))
        // The app draws its own title bar (buttons on the left in Kurdish).
        .decorations(false)
        .shadow(true)
        .resizable(flag("resizable"))
        .minimizable(!modal)
        .maximizable(flag("resizable"))
        .skip_taskbar(modal)
        .min_inner_size(320.0, 160.0)
        .disable_drag_drop_handler()
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(if title.is_empty() { "KEU" } else { &title });
        });
    if modal {
        if let Some(owner) = &owner {
            #[cfg(windows)]
            let tied = builder.owner(owner);
            #[cfg(not(windows))]
            let tied = builder.parent(owner);
            builder = match tied {
                Ok(b) => b,
                Err(_) => return deny,
            };
        }
    }
    match builder.build() {
        Ok(window) => {
            if modal {
                if let Some(owner) = owner {
                    let _ = owner.set_enabled(false);
                    DIALOG_OWNERS.lock().unwrap().push((label, owner.label().to_string()));
                }
            }
            tauri::webview::NewWindowResponse::Create { window }
        }
        Err(_) => deny,
    }
}

/// Window actions for the app's own title bar of a dialog window.
#[tauri::command]
fn dialog_window_do(app: tauri::AppHandle, label: String, action: String, width: Option<f64>, height: Option<f64>) -> Result<(), String> {
    use tauri::Manager;
    if !is_dialog_label(&label) {
        return Err("not a dialog window".into());
    }
    let Some(w) = app.get_webview_window(&label) else { return Ok(()) };
    let r = match action.as_str() {
        "minimize" => w.minimize(),
        "maximize" => if w.is_maximized().unwrap_or(false) { w.unmaximize() } else { w.maximize() },
        "close" => w.close(),
        "focus" => w.set_focus(),
        "drag" => w.start_dragging(),
        "size" => match (width, height) {
            (Some(width), Some(height)) => w.set_size(tauri::LogicalSize::new(width, height)),
            _ => Ok(()),
        },
        _ => Ok(()),
    };
    r.map_err(|e| e.to_string())
}

/// When a modal dialog window goes, its owner is usable again and comes to the front.
fn dialog_window_gone(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    let owner = {
        let mut list = DIALOG_OWNERS.lock().unwrap();
        let i = list.iter().position(|(l, _)| l == label);
        i.map(|i| list.remove(i).1)
    };
    if let Some(owner) = owner.and_then(|o| app.get_webview_window(&o)) {
        let _ = owner.set_enabled(true);
        let _ = owner.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Saved::default())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_export, show_in_folder, open_file, open_url, save_url, save_urls, list_scanners, scan_pages, dialog_window_do])
        .setup(|app| {
            // The main window is built here (not from the config alone) so that it can open pop-out windows.
            let config = app.config().app.windows.iter().find(|w| w.label == "main").cloned().ok_or("no main window in the config")?;
            let handle = app.handle().clone();
            tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_new_window(move |url, features| dialog_window(&handle, url, features))
                .build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window closes the whole app, pop-out windows included.
            if let tauri::WindowEvent::Destroyed = event {
                let app = tauri::Manager::app_handle(window);
                if window.label() == "main" {
                    app.exit(0);
                } else if is_dialog_label(window.label()) {
                    dialog_window_gone(app, window.label());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running the KEU app");
}
