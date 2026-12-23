/// The KEU staff app: a window that shows the React screens (../src). All data
/// comes from the KEU API over HTTPS; requests go through tauri-plugin-http so
/// the server needs no CORS settings. The app holds no database or S3 keys.
mod device;
mod photo_cut;
mod photo_tool;
mod update;
mod watchdog;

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

/// Save binary contents (base64), such as an Excel or PDF report, with the
/// Windows "Save as" dialog. Returns the saved path, or None when cancelled.
#[tauri::command]
async fn save_binary(app: tauri::AppHandle, saved: State<'_, Saved>, file_name: String, filter_name: String, extension: String, data: String) -> Result<Option<String>, String> {
    use base64::Engine;
    if !matches!(extension.as_str(), "xlsx" | "pdf" | "png") {
        return Err("unsupported file type".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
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
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    let path = path.to_string_lossy().into_owned();
    saved.0.lock().map_err(|e| e.to_string())?.insert(path.clone());
    Ok(Some(path))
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
  # Some drivers (e.g. Epson) ignore the JPEG request and send BMP or PNG.
  # Turn those into real JPEG so the page is not a BMP named .jpg.
  if ($img.FormatID -ne $jpeg) {
    try {
      $ip = New-Object -ComObject WIA.ImageProcess
      $ip.Filters.Add($ip.FilterInfos.Item('Convert').FilterID)
      $ip.Filters.Item(1).Properties.Item('FormatID').Value = $jpeg
      $ip.Filters.Item(1).Properties.Item('Quality').Value = 85
      $img = $ip.Apply($img)
    } catch {}
  }
  $ext = @{ '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}' = '.jpg'; '{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}' = '.png'; '{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}' = '.bmp'; '{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}' = '.tif' }[$img.FormatID]
  if ($null -eq $ext) { $ext = '.img' }
  $path = Join-Path $dir ('page-' + ($files.Count + 1) + $ext)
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

/// Scan pages and return their image bytes (base64), in order: JPEG when the
/// driver allows it (the app turns any other type into JPEG). The temp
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

/// Dialog windows: (label, owner label, blocks the owner now).
static DIALOGS: Mutex<Vec<(String, String, bool)>> = Mutex::new(Vec::new());
/// Dialog windows already shown (they open hidden; see show_dialog).
static SHOWN: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Dialog windows with a right-to-left title bar (Kurdish), to set it again after tao
/// rewrites the window style (set_resizable does).
static RTL: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn mark_shown(label: &str) -> bool {
    let mut list = SHOWN.lock().unwrap();
    if list.iter().any(|l| l == label) {
        return false;
    }
    list.push(label.to_string());
    if list.len() > 200 {
        list.remove(0);
    }
    true
}

fn is_dialog_label(label: &str) -> bool {
    label.strip_prefix("pop-").is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit()))
}

/// Ties a dialog window to its owner like a Windows form: it stays above the owner, has no
/// taskbar button, and in Kurdish its title bar is mirrored (buttons on the left).
/// Done after the window exists, so WebView2's link to the opener is not disturbed.
#[cfg(windows)]
fn tie_to_owner(window: &tauri::WebviewWindow, owner: Option<&tauri::WebviewWindow>, rtl: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::*;
    let Ok(h) = window.hwnd() else { return };
    let hwnd = HWND(h.0 as _);
    unsafe {
        if let Some(Ok(o)) = owner.map(|o| o.hwnd()) {
            SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, o.0 as isize);
        }
        // Set or clear: a spare window made in one language can be taken in the other.
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let bits = (WS_EX_LAYOUTRTL.0 | WS_EX_NOINHERITLAYOUT.0) as isize;
        let want = if rtl { ex | bits } else { ex & !bits };
        if want != ex {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, want);
        }
        let _ = SetWindowPos(hwnd, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
    }
}

/// Never let a dialog window stay hidden: show it after 2.5 s if the app has not.
fn show_later(app: &tauri::AppHandle, label: String) {
    use tauri::Manager;
    let later = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(2500));
        if let Some(w) = later.get_webview_window(&label) {
            if mark_shown(&label) {
                show_dialog(&w);
            }
        }
    });
}

/// Show a dialog window that was created hidden. Shown with Win32 directly: tao's own
/// show() rewrites the window's extended style from its own flags and so dropped the
/// right-to-left title bar (WS_EX_LAYOUTRTL) set by tie_to_owner (2026-12-14).
#[cfg(windows)]
fn show_dialog(window: &tauri::WebviewWindow) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::*;
    let Ok(h) = window.hwnd() else { return };
    let hwnd = HWND(h.0 as _);
    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetForegroundWindow(hwnd);
    }
    let _ = window.set_focus();
}

#[cfg(not(windows))]
fn show_dialog(window: &tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[cfg(not(windows))]
fn tie_to_owner(_window: &tauri::WebviewWindow, _owner: Option<&tauri::WebviewWindow>, _rtl: bool) {}

/// A dialog opened as its own window (window.open('/popout.html?…') from the app).
/// The window stays linked to the main window, whose code draws the dialog into it,
/// so it shares the sign-in and data. Any other address is refused.
///
/// The window itself is a plain Windows window with its own title bar. A borderless
/// window drawn by the app stayed blank on Windows (2026-12-13), so owner, taskbar and
/// right-to-left are set after it exists, and a modal dialog only blocks its owner once
/// the app has drawn it ("modal" below).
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
    let owner_label = q.get("owner").filter(|o| *o == "main" || is_dialog_label(o)).cloned().unwrap_or_else(|| "main".into());
    // The window must start empty (about:blank): WebView2 then loads the page itself and keeps
    // the link to the main window. A window that already loaded a page cannot be linked, and nothing opens.
    let blank = tauri::WebviewUrl::External("about:blank".parse().expect("about:blank"));
    let built = tauri::WebviewWindowBuilder::new(app, label.clone(), blank)
        .window_features(features)
        .title(q.get("title").map(String::as_str).unwrap_or("KEU"))
        .resizable(flag("resizable"))
        .maximizable(flag("resizable"))
        .min_inner_size(320.0, 160.0)
        // Hidden until the app has drawn the dialog ("show" below), on a white background:
        // no empty white or black window first.
        .visible(false)
        .background_color(tauri::window::Color(255, 255, 255, 255))
        .disable_drag_drop_handler()
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(if title.is_empty() { "KEU" } else { &title });
        })
        .build();
    match built {
        Ok(window) => {
            let _ = window.set_skip_taskbar(true);
            tie_to_owner(&window, app.get_webview_window(&owner_label).as_ref(), flag("rtl"));
            if flag("rtl") {
                RTL.lock().unwrap().push(label.clone());
            }
            DIALOGS.lock().unwrap().push((label.clone(), owner_label, false));
            // A spare window (made ahead of time, see src/ui/popout.ts) stays hidden until a
            // dialog takes it ("place"); any other window is shown anyway if the app has not
            // said it is drawn.
            if !flag("spare") {
                show_later(app, label);
            }
            tauri::webview::NewWindowResponse::Create { window }
        }
        Err(_) => deny,
    }
}

/// Things the app asks of a dialog window: focus, size, and "modal" (block the owner,
/// asked only after the dialog is drawn, so a window that fails can never lock the app).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn dialog_window_do(app: tauri::AppHandle, label: String, action: String, width: Option<f64>, height: Option<f64>, x: Option<f64>, y: Option<f64>, resizable: Option<bool>, rtl: Option<bool>) -> Result<(), String> {
    use tauri::Manager;
    if !is_dialog_label(&label) {
        return Err("not a dialog window".into());
    }
    let Some(w) = app.get_webview_window(&label) else { return Ok(()) };
    let r = match action.as_str() {
        "minimize" => w.minimize(),
        "maximize" => if w.is_maximized().unwrap_or(false) { w.unmaximize() } else { w.maximize() },
        // destroy, not close: close() only asks (CloseRequested) and a dialog window could
        // stay open when its own buttons ended it (Khalat, 2026-12-15); the title bar's X worked.
        // The owner is made usable first: see release_owner.
        "close" => {
            release_owner(&app, &label);
            w.destroy()
        }
        "focus" => {
            focus_window(&w);
            Ok(())
        }
        // A dialog takes the spare window: its place, size and whether it can be resized.
        "place" => {
            let r = resizable.unwrap_or(false);
            let _ = w.set_resizable(r);
            let _ = w.set_maximizable(r);
            // tao rewrote the style: set the title bar direction again (the window is still
            // hidden, no flicker). The app says the direction now: the language may have
            // changed since the spare was made. Closing the old spare and opening a new
            // window in the same moment froze the app on Windows (Khalat, 2026-12-15).
            let rtl_now = {
                let mut list = RTL.lock().unwrap();
                let was = list.iter().any(|l| *l == label);
                let now = rtl.unwrap_or(was);
                list.retain(|l| *l != label);
                if now {
                    list.push(label.clone());
                }
                now
            };
            tie_to_owner(&w, None, rtl_now);
            if let (Some(x), Some(y)) = (x, y) {
                let _ = w.set_position(tauri::LogicalPosition::new(x, y));
            }
            if let (Some(width), Some(height)) = (width, height) {
                let _ = w.set_size(tauri::LogicalSize::new(width, height));
            }
            show_later(&app, label.clone());
            Ok(())
        }
        "show" => {
            if mark_shown(&label) {
                show_dialog(&w);
            }
            Ok(())
        }
        "size" => match (width, height) {
            (Some(width), Some(height)) => w.set_size(tauri::LogicalSize::new(width, height)),
            _ => Ok(()),
        },
        "modal" => {
            let owner = {
                let mut list = DIALOGS.lock().unwrap();
                list.iter_mut().find(|d| d.0 == label).map(|d| { d.2 = true; d.1.clone() })
            };
            match owner.and_then(|o| app.get_webview_window(&o)) {
                Some(o) => o.set_enabled(false),
                None => Ok(()),
            }
        }
        _ => Ok(()),
    };
    r.map_err(|e| e.to_string())
}

/// A modal dialog is about to close: make its owner usable again now, before the dialog
/// window goes. Windows gives the focus to the owner of a closing window only when the
/// owner is enabled; while it is still disabled Windows activated another program
/// (Explorer, the browser) and KEU dropped behind them (Khalat, 2026-12-16).
fn release_owner(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    let owner = {
        let mut list = DIALOGS.lock().unwrap();
        let Some(d) = list.iter_mut().find(|d| d.0 == label) else { return };
        if !d.2 {
            return;
        }
        d.2 = false;
        let owner = d.1.clone();
        let still = list.iter().any(|d| d.1 == owner && d.2);
        if still {
            return;
        }
        owner
    };
    if let Some(o) = app.get_webview_window(&owner) {
        let _ = o.set_enabled(true);
        // Move to the owner now, while KEU is still the program in front. Left to Windows,
        // closing a dialog opened from another dialog (the camera on a form) brought
        // Explorer to the front (Khalat, 2026-12-23).
        if app.get_webview_window(label).is_some_and(|w| in_front(&w)) {
            focus_window(&o);
        }
    }
}

/// Whether this is the window the person is working in now.
#[cfg(windows)]
fn in_front(window: &tauri::WebviewWindow) -> bool {
    window.hwnd().is_ok_and(|h| unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() }.0 as isize == h.0 as isize)
}

#[cfg(not(windows))]
fn in_front(window: &tauri::WebviewWindow) -> bool {
    window.is_focused().unwrap_or(false)
}

/// Give a window the focus. Not only tao's set_focus: that one does nothing for a window
/// tao thinks is hidden, and dialog windows are shown with Win32 directly (show_dialog).
fn focus_window(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{IsWindowVisible, SetForegroundWindow};
        let hwnd = HWND(h.0 as _);
        unsafe {
            if IsWindowVisible(hwnd).as_bool() {
                let _ = SetForegroundWindow(hwnd);
            }
        }
    }
    let _ = window.set_focus();
}

/// When a dialog window goes, a blocked owner is usable again (unless another dialog still
/// blocks it) and comes to the front.
fn dialog_window_gone(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    RTL.lock().unwrap().retain(|l| l != label);
    let (owner, still_blocked) = {
        let mut list = DIALOGS.lock().unwrap();
        let Some(i) = list.iter().position(|d| d.0 == label) else { return };
        let (_, owner, _) = list.remove(i);
        let still = list.iter().any(|d| d.1 == owner && d.2);
        (owner, still)
    };
    if let Some(o) = app.get_webview_window(&owner) {
        if !still_blocked {
            let _ = o.set_enabled(true);
        }
        // Not when a KEU window has the focus already (release_owner gave it, or the next
        // dialog is open: the photo window after the camera).
        if !still_blocked && !app.webview_windows().values().any(in_front) {
            focus_window(&o);
        }
    }
}

/* ---- Splash screen -------------------------------------------------------- */

/// The app has drawn its first screen: show the main window and close the splash.
#[tauri::command]
fn app_ready(app: tauri::AppHandle) {
    show_main(&app);
}

fn show_main(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Some(main) = app.get_webview_window("main") {
        if !main.is_visible().unwrap_or(true) {
            let _ = main.show();
            let _ = main.set_focus();
        }
    }
    if let Some(splash) = app.get_webview_window("splash") {
        let _ = splash.close();
    }
}

/// A value the setup left for the app in HKCU\Software\KEU\Setup, given once: it is
/// removed when read, so a later choice in the app stays.
fn take_setup_value(name: &str) -> Option<String> {
    #[cfg(windows)]
    {
        use windows::core::{HSTRING, PCWSTR};
        use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
        let key = HSTRING::from(r"Software\KEU\Setup");
        let value = HSTRING::from(name);
        let mut buf = [0u16; 512];
        let mut size = (buf.len() * 2) as u32;
        let found = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                PCWSTR(key.as_ptr()),
                PCWSTR(value.as_ptr()),
                RRF_RT_REG_SZ,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&mut size),
            )
        }
        .is_ok();
        if !found {
            return None;
        }
        unsafe {
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, PCWSTR(key.as_ptr()), PCWSTR(value.as_ptr()));
        }
        let len = (size as usize / 2).min(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]).trim_end_matches('\0').trim().to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = name;
        None
    }
}

/// The language chosen in the setup (value AppLanguage: "ku" or "en"), given once after
/// an install.
#[tauri::command]
fn setup_language() -> Option<String> {
    take_setup_value("AppLanguage").filter(|t| matches!(t.as_str(), "ku" | "en"))
}

/// The server address given to the setup (`/SERVER=https://...`, value ServerUrl), given
/// once after an install: IT can set it on every computer with a silent install.
#[tauri::command]
fn setup_server() -> Option<String> {
    take_setup_value("ServerUrl").filter(|t| (t.starts_with("https://") || t.starts_with("http://")) && t.len() > 10 && !t.contains(char::is_whitespace))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Started only to find the person in a photo (src/photo_cut.rs): no window.
    if photo_cut::run_if_asked() {
        return;
    }
    // Another KEU still running: bring it forward, or end it if it is frozen (src/watchdog.rs).
    if !watchdog::before_start() {
        return;
    }
    tauri::Builder::default()
        .manage(Saved::default())
        .manage(update::Pending::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_export,
            save_binary, show_in_folder, open_file, open_url, save_url, save_urls, list_scanners, scan_pages, dialog_window_do, app_ready,
            device::device_info, device::device_token, device::set_device_token,
            update::update_supported, update::update_download, update::update_install, setup_language, setup_server, watchdog::alive,
            photo_tool::photo_tool_ready, photo_tool::photo_tool_download, photo_tool::photo_tool_cut, photo_tool::photo_tool_remove])
        .setup(|app| {
            // The main window is built here (not from the config alone) so that it can open pop-out windows.
            let config = app.config().app.windows.iter().find(|w| w.label == "main").cloned().ok_or("no main window in the config")?;
            let handle = app.handle().clone();
            tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_new_window(move |url, features| dialog_window(&handle, url, features))
                .build()?;
            // A small splash window while the main window (hidden until drawn) loads.
            tauri::WebviewWindowBuilder::new(app.handle(), "splash", tauri::WebviewUrl::App("splash.html".into()))
                .title("KEU")
                .inner_size(440.0, 270.0)
                .center()
                .decorations(false)
                .resizable(false)
                .build()?;
            watchdog::start(app.handle());
            // Never stay on the splash: show the main window anyway if the app has not said it is ready.
            let late = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(15));
                let again = late.clone();
                let _ = late.run_on_main_thread(move || show_main(&again));
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // The title bar's X or Alt+F4 on a dialog only asks, like FormClosing in Windows
            // Forms: the app runs the dialog's own close (which may first ask "save changes?")
            // and ends the window itself ("close" in dialog_window_do, which also makes the
            // owner usable again). Closing at once left the save question with no form behind
            // it, and its buttons did nothing (Khalat, 2026-12-21).
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if is_dialog_label(window.label()) {
                    use tauri::Emitter;
                    let app = tauri::Manager::app_handle(window);
                    if app.emit_to("main", "dialog-close-requested", window.label()).is_ok() {
                        api.prevent_close();
                    } else {
                        release_owner(app, window.label());
                    }
                }
            }
            // Closing the main window closes the whole app, pop-out windows included.
            if let tauri::WindowEvent::Destroyed = event {
                let app = tauri::Manager::app_handle(window);
                if window.label() == "main" {
                    // An update downloaded earlier ("Later") installs as KEU closes.
                    update::install_on_exit(app);
                    app.exit(0);
                } else if is_dialog_label(window.label()) {
                    dialog_window_gone(app, window.label());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running the KEU app");
}
