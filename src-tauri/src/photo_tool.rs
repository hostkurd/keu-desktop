//! The files behind "White background" in the photo window: a model that finds
//! the person (BiRefNet Lite, MIT) and the engine that runs it (ONNX Runtime,
//! MIT, with the Microsoft runtime files it needs). They are not part of KEU
//! or its setup (120 MB): the first time someone ticks White background they
//! are downloaded from the CDN and kept next to the .exe, in
//! `tools\white-background\2\`. Updates leave that folder alone and the
//! uninstaller removes it (nsis/installer.nsi). A better version of the files
//! goes to folder 3, with its own checksums here. photo_cut.rs uses them.

use crate::photo_cut;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use tauri_plugin_http::reqwest;

struct ToolFile {
    name: &'static str,
    size: u64,
    sha256: &'static str,
}

const BASE_URL: &str = "https://cdn.keu92.org/tools/white-background/2";
const FILES: [ToolFile; 6] = [
    ToolFile { name: photo_cut::MODEL, size: 98_484_532, sha256: "eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516" },
    ToolFile { name: photo_cut::ENGINE, size: 20_602_168, sha256: "348c3d29d6995eee37e3451825eaddb7ea7400be3afda6ca2286b12bc775f042" },
    ToolFile { name: "msvcp140.dll", size: 643_512, sha256: "7c26614e1d733892c2deac7e245ce115504b1d80592dd0a01b08e3e5a55f89ca" },
    ToolFile { name: "msvcp140_1.dll", size: 35_768, sha256: "206c931bf90fdad8816de3b5e2ef80b2bcaa9406c89ecc05fe6fddffe251e982" },
    ToolFile { name: "vcruntime140.dll", size: 178_616, sha256: "d1f4225df2cd877dbf130d5668a021dce3f94118455ff5ec952061c30afc9ce7" },
    ToolFile { name: "vcruntime140_1.dll", size: 50_112, sha256: "a7146c08f89fe5b04541ab507cdb59ff7b44534d4ba3c668a426c6450a03434e" },
];
/// Folders of earlier versions of the files.
const OLD: [&str; 1] = ["1"];

/// `tools\white-background` next to the .exe.
fn tool_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let folder = exe.parent().ok_or("no program folder")?;
    Ok(folder.join("tools").join("white-background"))
}

fn files_dir() -> Result<PathBuf, String> {
    Ok(tool_dir()?.join("2"))
}

fn hex(hash: &[u8]) -> String {
    hash.iter().map(|b| format!("{b:02x}")).collect()
}

/// The file's bytes, only when it is complete and unchanged.
fn read_checked(dir: &Path, file: &ToolFile) -> Result<Vec<u8>, String> {
    let bytes = std::fs::read(dir.join(file.name)).map_err(|e| e.to_string())?;
    if bytes.len() as u64 != file.size || hex(&Sha256::digest(&bytes)) != file.sha256 {
        return Err(format!("{} is damaged", file.name));
    }
    Ok(bytes)
}

/// Downloads the files that are missing or damaged. Each one is written under
/// a temporary name and gets its own name only after its checksum matched, so
/// a stopped download never leaves a half file that looks ready.
/// Errors start with "disk:" when the folder cannot be written.
async fn fetch(base: &str, dir: &Path, files: &[ToolFile], mut progress: impl FnMut(u64)) -> Result<(), String> {
    let disk = |e: std::io::Error| format!("disk: {e}");
    std::fs::create_dir_all(dir).map_err(disk)?;
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .read_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let mut done: u64 = 0;
    for file in files {
        if read_checked(dir, file).is_ok() {
            done += file.size;
            progress(done);
            continue;
        }
        let part = dir.join(format!("{}.part", file.name));
        let result = async {
            let mut response = client.get(format!("{base}/{}", file.name)).send().await.map_err(|e| e.to_string())?;
            if !response.status().is_success() {
                return Err(format!("download failed ({})", response.status()));
            }
            let mut out = std::fs::File::create(&part).map_err(disk)?;
            let mut hash = Sha256::new();
            let mut size: u64 = 0;
            while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
                size += chunk.len() as u64;
                if size > file.size {
                    break;
                }
                hash.update(&chunk);
                out.write_all(&chunk).map_err(disk)?;
                progress(done + size);
            }
            if size != file.size || hex(&hash.finalize()) != file.sha256 {
                return Err(format!("{} did not match its checksum", file.name));
            }
            out.sync_all().map_err(disk)?;
            drop(out);
            std::fs::rename(&part, dir.join(file.name)).map_err(disk)
        }
        .await;
        if result.is_err() {
            let _ = std::fs::remove_file(&part);
            return result;
        }
        done += file.size;
    }
    Ok(())
}

/// Whether all files are on this computer, complete and unchanged.
#[tauri::command]
pub async fn photo_tool_ready() -> Result<bool, String> {
    let dir = files_dir()?;
    tauri::async_runtime::spawn_blocking(move || FILES.iter().all(|f| read_checked(&dir, f).is_ok()))
        .await
        .map_err(|e| e.to_string())
}

/// Download the files. Emits "photo-tool-progress" (bytes so far).
#[tauri::command]
pub async fn photo_tool_download(app: AppHandle) -> Result<(), String> {
    let mut last = 0;
    fetch(BASE_URL, &files_dir()?, &FILES, |done| {
        // Every 200 KB is enough for the bar.
        if done - last >= 200_000 {
            last = done;
            let _ = app.emit("photo-tool-progress", done);
        }
    })
    .await?;
    for old in OLD {
        let _ = std::fs::remove_dir_all(tool_dir()?.join(old));
    }
    Ok(())
}

/// Finds the person: takes the photo as 512 x 512 RGB bytes and answers with
/// one byte for each pixel (255 = the person). "files:" starts the error when
/// the files are gone or damaged.
#[tauri::command]
pub async fn photo_tool_cut(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(rgb) = request.body() else { return Err("no photo".into()) };
    let (dir, rgb) = (files_dir()?, rgb.clone());
    tauri::async_runtime::spawn_blocking(move || {
        // Checked every time: these files run as a program.
        for file in &FILES {
            read_checked(&dir, file).map_err(|e| format!("files: {e}"))?;
        }
        photo_cut::cut(&dir, &rgb).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Delete the files (Settings). They are downloaded again when next used.
#[tauri::command]
pub fn photo_tool_remove() -> Result<(), String> {
    let dir = tool_dir()?;
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    // The tools folder itself goes only when nothing else is in it.
    if let Some(tools) = dir.parent() {
        let _ = std::fs::remove_dir(tools);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    // sha256 of "hello"
    const HELLO: ToolFile = ToolFile { name: "a.bin", size: 5, sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" };

    /// Answers every request with `body`; returns the address.
    fn server(status: &'static str, body: &'static [u8]) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let _ = stream.read(&mut [0; 2048]);
                let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = stream.write_all(body);
            }
        });
        address
    }

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("keu-photo-tool-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    fn run(base: &str, dir: &Path) -> (Result<(), String>, u64) {
        let mut seen = 0;
        let r = tauri::async_runtime::block_on(fetch(base, dir, &[HELLO], |n| seen = n));
        (r, seen)
    }

    #[test]
    fn downloads_and_keeps_a_good_file() {
        let dir = folder("good");
        assert!(read_checked(&dir, &HELLO).is_err());
        assert_eq!(run(&server("200 OK", b"hello"), &dir), (Ok(()), 5));
        assert_eq!(read_checked(&dir, &HELLO).unwrap(), b"hello");
        // Already there: no server is needed.
        assert_eq!(run("http://127.0.0.1:1", &dir), (Ok(()), 5));
    }

    #[test]
    fn replaces_a_damaged_file() {
        let dir = folder("damaged");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.bin"), b"hellO").unwrap();
        assert!(read_checked(&dir, &HELLO).is_err());
        assert!(run(&server("200 OK", b"hello"), &dir).0.is_ok());
        assert!(read_checked(&dir, &HELLO).is_ok());
    }

    #[test]
    fn refuses_wrong_short_long_and_missing_files() {
        for (name, status, body) in [("wrong", "200 OK", &b"hellO"[..]), ("short", "200 OK", b"hell"), ("long", "200 OK", b"hello!"), ("missing", "404 Not Found", b"hello")] {
            let dir = folder(name);
            assert!(run(&server(status, body), &dir).0.is_err(), "{name}");
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0, "{name} left a file");
        }
    }

    #[test]
    fn says_when_the_folder_cannot_be_written() {
        let dir = folder("disk");
        std::fs::write(&dir, b"a file, not a folder").unwrap();
        assert!(run("http://127.0.0.1:1", &dir).0.unwrap_err().starts_with("disk:"));
    }
}
