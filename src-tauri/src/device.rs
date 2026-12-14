//! This computer, as the union's license sees it.
//!
//! - `device_info`: Windows' own MachineGuid (stays the same when the app is
//!   reinstalled), the computer name, the Windows user and the Windows version.
//! - `device_token` / `set_device_token`: the token the server gave this
//!   computer when it was activated. It is kept encrypted with Windows DPAPI
//!   for this computer (CRYPTPROTECT_LOCAL_MACHINE) in
//!   C:\ProgramData\KEU\device.bin, so every Windows user of the computer
//!   shares one activation, and a copy of the file is useless on another
//!   computer. The server also checks the token against the MachineGuid.

#[derive(serde::Serialize)]
pub struct DeviceInfo {
    machine_id: String,
    name: String,
    user: String,
    os: String,
}

#[tauri::command]
pub fn device_info() -> Result<DeviceInfo, String> {
    Ok(DeviceInfo {
        machine_id: imp::machine_id()?,
        name: std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_default(),
        user: std::env::var("USERNAME").or_else(|_| std::env::var("USER")).unwrap_or_default(),
        os: imp::os_name(),
    })
}

#[tauri::command]
pub fn device_token(app: tauri::AppHandle) -> Result<Option<String>, String> {
    for path in token_paths(&app) {
        if let Ok(bytes) = std::fs::read(&path) {
            if let Ok(plain) = imp::unprotect(&bytes) {
                if let Ok(token) = String::from_utf8(plain) {
                    return Ok(Some(token));
                }
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn set_device_token(app: tauri::AppHandle, token: Option<String>) -> Result<(), String> {
    let paths = token_paths(&app);
    let Some(token) = token else {
        for path in &paths {
            let _ = std::fs::remove_file(path);
        }
        return Ok(());
    };
    if !token.chars().all(|c| c.is_ascii_hexdigit()) || token.len() > 128 {
        return Err("not a device token".into());
    }
    let data = imp::protect(token.as_bytes())?;
    let mut last = String::from("no place to keep the activation");
    for path in &paths {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        match std::fs::write(path, &data) {
            Ok(()) => return Ok(()),
            Err(e) => last = e.to_string(),
        }
    }
    Err(last)
}

/// Shared by every Windows user first (ProgramData), then this user's own app data.
fn token_paths(app: &tauri::AppHandle) -> Vec<std::path::PathBuf> {
    use tauri::Manager;
    let mut paths = Vec::new();
    if let Ok(program_data) = std::env::var("ProgramData") {
        paths.push(std::path::PathBuf::from(program_data).join("KEU").join("device.bin"));
    }
    if let Ok(dir) = app.path().app_local_data_dir() {
        paths.push(dir.join("device.bin"));
    }
    paths
}

#[cfg(windows)]
mod imp {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_LOCAL_MACHINE, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY};

    /// Extra entropy so other programs using DPAPI on this computer cannot read it by accident.
    const ENTROPY: &[u8] = b"KEU staff app device token";

    fn reg_string(key: &str, value: &str) -> Option<String> {
        let key = HSTRING::from(key);
        let value = HSTRING::from(value);
        let mut buf = [0u16; 512];
        let mut size = (buf.len() * 2) as u32;
        let result = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                PCWSTR(key.as_ptr()),
                PCWSTR(value.as_ptr()),
                RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&mut size),
            )
        };
        if result.is_err() {
            return None;
        }
        let len = (size as usize / 2).min(buf.len());
        let text = String::from_utf16_lossy(&buf[..len]);
        Some(text.trim_end_matches('\0').trim().to_string())
    }

    fn reg_dword(key: &str, value: &str) -> Option<u32> {
        let key = HSTRING::from(key);
        let value = HSTRING::from(value);
        let mut data = 0u32;
        let mut size = 4u32;
        let result = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                PCWSTR(key.as_ptr()),
                PCWSTR(value.as_ptr()),
                RRF_RT_REG_DWORD | RRF_SUBKEY_WOW6464KEY,
                None,
                Some((&mut data as *mut u32).cast()),
                Some(&mut size),
            )
        };
        result.is_ok().then_some(data)
    }

    pub fn machine_id() -> Result<String, String> {
        reg_string(r"SOFTWARE\Microsoft\Cryptography", "MachineGuid")
            .filter(|id| !id.is_empty())
            .map(|id| id.to_lowercase())
            .ok_or_else(|| "Windows did not give this computer's ID (MachineGuid).".to_string())
    }

    /// "Windows 11 Pro 24H2 (build 26100)". Windows 11 still says "Windows 10"
    /// in ProductName; build 22000 and later is Windows 11.
    pub fn os_name() -> String {
        const KEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        let mut name = reg_string(KEY, "ProductName").unwrap_or_else(|| "Windows".into());
        let build = reg_string(KEY, "CurrentBuildNumber").and_then(|b| b.parse::<u32>().ok());
        if build.unwrap_or(0) >= 22000 && name.starts_with("Windows 10") {
            name = name.replacen("Windows 10", "Windows 11", 1);
        }
        if let Some(version) = reg_string(KEY, "DisplayVersion").or_else(|| reg_string(KEY, "ReleaseId")) {
            name = format!("{name} {version}");
        }
        if let Some(build) = build {
            let ubr = reg_dword(KEY, "UBR").map(|u| format!(".{u}")).unwrap_or_default();
            name = format!("{name} (build {build}{ubr})");
        }
        name
    }

    fn blob(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 }
    }

    fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        let bytes = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize) }.to_vec();
        unsafe {
            let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        }
        bytes
    }

    pub fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        unsafe {
            CryptProtectData(&input, PCWSTR::null(), Some(&entropy), None, None, CRYPTPROTECT_LOCAL_MACHINE | CRYPTPROTECT_UI_FORBIDDEN, &mut out)
        }
        .map_err(|e| e.to_string())?;
        Ok(take(out))
    }

    pub fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(data);
        let entropy = blob(ENTROPY);
        let mut out = CRYPT_INTEGER_BLOB::default();
        unsafe { CryptUnprotectData(&input, None, Some(&entropy), None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out) }.map_err(|e| e.to_string())?;
        Ok(take(out))
    }
}

/// Other systems (development only): a stand-in id and a plain file.
#[cfg(not(windows))]
mod imp {
    pub fn machine_id() -> Result<String, String> {
        std::fs::read_to_string("/etc/machine-id").map(|s| s.trim().to_string()).map_err(|e| e.to_string())
    }

    pub fn os_name() -> String {
        std::env::consts::OS.to_string()
    }

    pub fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }

    pub fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
        Ok(data.to_vec())
    }
}
