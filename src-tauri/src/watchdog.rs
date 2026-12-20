//! Keeps a frozen KEU from locking the computer's KEU for good (Khalat, 2026-12-20).
//!
//! What happened: a dialog window got stuck while opening (WebView2 showed it as
//! "about:blank"), the whole app stopped answering and even its X did nothing. After
//! "End task" the app's WebView2 parts kept running in the background, and every new
//! KEU joined them and froze at once, even on the sign-in screen and offline. Only
//! ending "KEU (8)" under Background processes (or restarting Windows) brought it back.
//!
//! Two guards:
//! - `before_start`: when KEU starts and another KEU of this Windows user is still
//!   running, a healthy one is brought to the front and this one closes; a frozen one
//!   (no sign of life for a while) is ended together with its WebView2 parts, so the
//!   new KEU starts clean.
//! - `start`: while KEU runs, the app is asked for a sign of life every few seconds
//!   (through the main thread and the page, so a stop in either is seen). With no
//!   answer for a minute, a Windows message asks whether to restart KEU; Yes ends this
//!   KEU with all its parts and opens a new one.
//!
//! The sign of life is also written to `%LOCALAPPDATA%\org.keu92.staff\alive`
//! ("<process id> <unix ms>"), which is how a new KEU knows whether the old one is alive.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Last sign of life from the page (unix ms); 0 until the page first answers.
static LAST: AtomicU64 = AtomicU64::new(0);

/// Ask for a sign of life this often.
const PING: Duration = Duration::from_secs(5);
/// No sign of life for this long: KEU is frozen.
const FROZEN_MS: u64 = 60_000;
/// Another KEU whose last sign of life is older than this is taken as frozen.
const STALE_MS: u64 = 45_000;
/// A KEU started this recently may not have shown a sign of life yet.
const STARTING_MS: u64 = 40_000;

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn alive_path() -> Option<std::path::PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    Some(std::path::PathBuf::from(base).join("org.keu92.staff").join("alive"))
}

/// The page is alive (called by the watchdog's script in the main window).
#[tauri::command]
pub async fn alive() {
    let now = now_ms();
    LAST.store(now, Ordering::Relaxed);
    if let Some(path) = alive_path() {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(path, format!("{} {}", std::process::id(), now));
    }
}

/// Starts the watchdog thread (call once, from setup).
pub fn start(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut asked_until = 0u64;
        let mut last_tick = now_ms();
        loop {
            std::thread::sleep(PING);
            let now = now_ms();
            // The computer slept (or this thread was held up): start counting again.
            if now.saturating_sub(last_tick) > PING.as_millis() as u64 * 4 {
                if LAST.load(Ordering::Relaxed) != 0 {
                    LAST.store(now, Ordering::Relaxed);
                }
            }
            last_tick = now;
            // Ask for a sign of life. Posted to the main thread, which runs a script in the
            // page; the script calls `alive`. Nothing here waits, so a stop anywhere just
            // means no answer.
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                use tauri::Manager;
                if let Some(main) = handle.get_webview_window("main") {
                    let _ = main.eval("window.__TAURI_INTERNALS__&&window.__TAURI_INTERNALS__.invoke('alive').catch(function(){})");
                }
            });
            let last = LAST.load(Ordering::Relaxed);
            if last == 0 || now < asked_until || now.saturating_sub(last) < FROZEN_MS {
                continue;
            }
            if imp::ask_restart() {
                imp::restart();
            }
            // "No": wait a full minute more before asking again.
            asked_until = now_ms() + FROZEN_MS;
        }
    });
}

/// Before KEU starts: deal with another KEU of this user that is still running.
/// Returns false when this KEU should close (the other one is fine and was brought forward).
pub fn before_start() -> bool {
    imp::before_start()
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{BOOL, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND, LPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::RemoteDesktop::ProcessIdToSessionId;
    use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, TerminateProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsIconic, IsWindowVisible, MessageBoxW, SetForegroundWindow, ShowWindow, IDYES, MB_DEFBUTTON1, MB_ICONWARNING, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO, SW_RESTORE,
    };

    struct Proc {
        pid: u32,
        parent: u32,
        name: String,
    }

    fn processes() -> Vec<Proc> {
        let mut out = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            if Process32FirstW(snap, &mut e).is_ok() {
                loop {
                    let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                    out.push(Proc { pid: e.th32ProcessID, parent: e.th32ParentProcessID, name: String::from_utf16_lossy(&e.szExeFile[..len]) });
                    if Process32NextW(snap, &mut e).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        out
    }

    fn session_of(pid: u32) -> Option<u32> {
        let mut s = 0u32;
        unsafe { ProcessIdToSessionId(pid, &mut s).ok().map(|_| s) }
    }

    /// When the process started (unix ms), if Windows says.
    fn started_ms(pid: u32) -> Option<u64> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let (mut c, mut x, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
            let ok = GetProcessTimes(h, &mut c, &mut x, &mut k, &mut u).is_ok();
            let _ = CloseHandle(h);
            if !ok {
                return None;
            }
            // FILETIME: 100 ns since 1601-01-01.
            let t = ((c.dwHighDateTime as u64) << 32) | c.dwLowDateTime as u64;
            Some((t / 10_000).saturating_sub(11_644_473_600_000))
        }
    }

    /// The process and everything it started (WebView2 parts), children first.
    fn tree(all: &[Proc], root: u32) -> Vec<u32> {
        let mut out = Vec::new();
        let mut stack = vec![root];
        while let Some(pid) = stack.pop() {
            out.push(pid);
            for p in all.iter().filter(|p| p.parent == pid && p.pid != pid && p.pid != 0) {
                if !out.contains(&p.pid) && !stack.contains(&p.pid) {
                    stack.push(p.pid);
                }
            }
        }
        out.reverse();
        out
    }

    fn end_tree(root: u32, wait: bool) {
        let all = processes();
        let me = std::process::id();
        for pid in tree(&all, root) {
            if pid == me {
                continue;
            }
            unsafe {
                if let Ok(h) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid) {
                    let _ = TerminateProcess(h, 1);
                    if wait {
                        let _ = WaitForSingleObject(h, 3000);
                    }
                    let _ = CloseHandle(h);
                }
            }
        }
    }

    fn running(pid: u32) -> bool {
        processes().iter().any(|p| p.pid == pid)
    }

    /// Bring a process's visible window to the front.
    fn bring_forward(pid: u32) {
        unsafe extern "system" fn each(hwnd: HWND, lp: LPARAM) -> BOOL {
            let mut owner = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut owner));
            if owner as isize == lp.0 && IsWindowVisible(hwnd).as_bool() {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
                let _ = SetForegroundWindow(hwnd);
                return BOOL(0);
            }
            BOOL(1)
        }
        unsafe {
            let _ = EnumWindows(Some(each), LPARAM(pid as isize));
        }
    }

    /// The other KEU's last sign of life, if the alive file is its.
    fn last_alive(pid: u32) -> Option<u64> {
        let text = std::fs::read_to_string(alive_path()?).ok()?;
        let mut parts = text.split_whitespace();
        let p: u32 = parts.next()?.parse().ok()?;
        let t: u64 = parts.next()?.parse().ok()?;
        (p == pid).then_some(t)
    }

    pub fn before_start() -> bool {
        let me = std::process::id();
        let Some(my_session) = session_of(me) else { return true };
        let Some(my_name) = std::env::current_exe().ok().and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase())) else { return true };
        let others: Vec<u32> = processes()
            .into_iter()
            .filter(|p| p.pid != me && p.name.to_lowercase() == my_name && session_of(p.pid) == Some(my_session))
            .map(|p| p.pid)
            .collect();
        for pid in others {
            // A KEU that is closing (an update, a restart) gets a moment to finish.
            for _ in 0..15 {
                if !running(pid) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(200));
            }
            if !running(pid) {
                continue;
            }
            let now = now_ms();
            let fresh = last_alive(pid).is_some_and(|t| now.saturating_sub(t) < STALE_MS);
            let starting = started_ms(pid).is_some_and(|t| now.saturating_sub(t) < STARTING_MS);
            if fresh {
                bring_forward(pid);
                return false;
            }
            if starting {
                return false;
            }
            // Frozen: end it and its WebView2 parts, so this KEU does not join them.
            end_tree(pid, true);
        }
        true
    }

    pub fn ask_restart() -> bool {
        let title = HSTRING::from("KEU");
        let text = HSTRING::from(
            "KEU وەڵام ناداتەوە.\nدەتەوێت KEU دابخرێت و دووبارە بکرێتەوە؟ گۆڕانکارییە پاشەکەوت نەکراوەکان ون دەبن.\n\n\
             KEU is not responding.\nClose KEU and open it again? Changes that were not saved are lost.",
        );
        let r = unsafe { MessageBoxW(None, PCWSTR(text.as_ptr()), PCWSTR(title.as_ptr()), MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON1 | MB_TOPMOST | MB_SETFOREGROUND) };
        r == IDYES
    }

    /// End this KEU's WebView2 parts, open a new KEU and end this one.
    pub fn restart() -> ! {
        end_tree(std::process::id(), true);
        if let Some(path) = alive_path() {
            let _ = std::fs::remove_file(path);
        }
        if let Ok(exe) = std::env::current_exe() {
            let _ = std::process::Command::new(exe).spawn();
        }
        std::process::exit(0);
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn before_start() -> bool {
        true
    }
    pub fn ask_restart() -> bool {
        false
    }
    pub fn restart() -> ! {
        std::process::exit(0)
    }
}
