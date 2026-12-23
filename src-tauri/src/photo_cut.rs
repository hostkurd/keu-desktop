//! Finds the person in a photo for "White background", with the downloaded
//! model and engine (photo_tool.rs). The photo never leaves this computer.
//!
//! The work runs in a second, short-lived KEU process (`KEU.exe --photo-cut
//! <folder>`): the model needs a lot of memory for a few seconds, a crash in
//! the engine cannot take KEU and unsaved forms with it, and the files are not
//! in use afterwards, so Settings and the uninstaller can delete them.
//!
//! The process reads SIDE x SIDE RGB bytes and writes SIDE x SIDE bytes: how
//! much each pixel belongs to the person (0 to 255).

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SIDE: usize = 512;
const RGB: usize = SIDE * SIDE * 3;
const FLAG: &str = "--photo-cut";
/// A slow computer needs several seconds; after this long something is wrong.
const LIMIT: Duration = Duration::from_secs(120);

pub const MODEL: &str = "person.onnx";
pub const ENGINE: &str = "onnxruntime.dll";

/// Does the work and returns true when this process was started for it.
pub fn run_if_asked() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().is_none_or(|a| a != FLAG) {
        return false;
    }
    let result = args.next().ok_or_else(|| "no folder".to_string()).and_then(|dir| {
        let mut rgb = Vec::with_capacity(RGB);
        std::io::stdin().read_to_end(&mut rgb).map_err(|e| e.to_string())?;
        let mask = find_person(Path::new(&dir), &rgb)?;
        std::io::stdout().write_all(&mask).map_err(|e| e.to_string())
    });
    if let Err(e) = result {
        let _ = write!(std::io::stderr(), "{e}");
        std::process::exit(1);
    }
    true
}

/// The Microsoft runtime files the engine needs are next to it, not next to KEU.exe.
#[cfg(windows)]
fn search_in(dir: &Path) -> Result<(), String> {
    use windows::{core::HSTRING, Win32::System::LibraryLoader::SetDllDirectoryW};
    unsafe { SetDllDirectoryW(&HSTRING::from(dir)) }.map_err(|e| e.to_string())
}
#[cfg(not(windows))]
fn search_in(_: &Path) -> Result<(), String> {
    Ok(())
}

/// The model's input: colours one after the other, scaled the way it was trained.
fn model_input(rgb: &[u8]) -> Result<Vec<f32>, String> {
    if rgb.len() != RGB {
        return Err(format!("the photo has {} bytes instead of {RGB}", rgb.len()));
    }
    const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
    const STD: [f32; 3] = [0.229, 0.224, 0.225];
    Ok((0..3).flat_map(|c| rgb.iter().skip(c).step_by(3).map(move |&v| (v as f32 / 255.0 - MEAN[c]) / STD[c])).collect())
}

fn find_person(dir: &Path, rgb: &[u8]) -> Result<Vec<u8>, String> {
    let input = model_input(rgb)?;
    search_in(dir)?;
    let text = |e: &dyn std::fmt::Display| e.to_string();
    let engine = ort::init_from(dir.join(ENGINE)).map_err(|e| text(&e))?.build().map_err(|e| text(&e))?;
    let mut session = ort::session::Session::builder(&engine).map_err(|e| text(&e))?.commit_from_file(dir.join(MODEL)).map_err(|e| text(&e))?;
    let input = ort::value::Tensor::from_array(([1usize, 3, SIDE, SIDE], input)).map_err(|e| text(&e))?;
    let outputs = session.run(ort::inputs![input]).map_err(|e| text(&e))?;
    let (_, scores) = outputs[0].try_extract_tensor::<f32>().map_err(|e| text(&e))?;
    if scores.len() != SIDE * SIDE {
        return Err("unexpected answer from the model".into());
    }
    Ok(scores.iter().map(|s| (255.0 / (1.0 + (-s).exp())).round() as u8).collect())
}

/// Runs `command` with `input`, at most `limit` long, and returns what it wrote.
fn ask(mut command: Command, input: &[u8], limit: Duration) -> Result<Vec<u8>, String> {
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    std::thread::scope(|s| {
        // Each pipe has its own thread, so neither side can wait for the other forever.
        s.spawn(move || stdin.map(|mut p| p.write_all(input)));
        let read = |pipe: Option<Box<dyn Read + Send>>| move || { let mut b = Vec::new(); if let Some(mut p) = pipe { let _ = p.read_to_end(&mut b); } b };
        let out = s.spawn(read(stdout.map(|p| Box::new(p) as _)));
        let err = s.spawn(read(stderr.map(|p| Box::new(p) as _)));
        let start = Instant::now();
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Ok(status),
                Ok(None) if start.elapsed() < limit => std::thread::sleep(Duration::from_millis(30)),
                stopped => {
                    let _ = child.kill();
                    let _ = child.wait();
                    break Err(stopped.err().map_or("took too long".to_string(), |e| e.to_string()));
                }
            }
        };
        let (out, err) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
        match status? {
            s if s.success() => Ok(out),
            s => Err(format!("{s}: {}", String::from_utf8_lossy(&err))),
        }
    })
}

/// The person's share of every pixel of a SIDE x SIDE photo. `dir` holds the checked files.
pub fn cut(dir: &Path, rgb: &[u8]) -> Result<Vec<u8>, String> {
    let mut command = Command::new(std::env::current_exe().map_err(|e| e.to_string())?);
    command.arg(FLAG).arg(dir);
    let mask = ask(command, rgb, LIMIT)?;
    if mask.len() != SIDE * SIDE {
        return Err("unexpected answer".into());
    }
    Ok(mask)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colours_are_split_and_scaled() {
        let rgb: Vec<u8> = [255, 0, 0].repeat(SIDE * SIDE);
        let x = model_input(&rgb).unwrap();
        assert_eq!(x.len(), RGB);
        assert!((x[0] - (1.0 - 0.485) / 0.229).abs() < 1e-5);
        assert!((x[SIDE * SIDE] + 0.456 / 0.224).abs() < 1e-5);
        assert!((x[RGB - 1] + 0.406 / 0.225).abs() < 1e-5);
        assert!(model_input(&rgb[1..]).is_err());
    }

    #[test]
    fn a_missing_engine_is_an_error() {
        let dir = std::env::temp_dir().join("keu-photo-cut-nothing-here");
        assert!(find_person(&dir, &vec![0; RGB]).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn answers_errors_and_time_limit() {
        let sh = |script: &str| { let mut c = Command::new("sh"); c.args(["-c", script]); c };
        let big = vec![7u8; 1_000_000];
        assert_eq!(ask(sh("cat"), &big, LIMIT).unwrap(), big);
        assert!(ask(sh("echo broken >&2; exit 3"), &big, LIMIT).unwrap_err().contains("broken"));
        assert_eq!(ask(sh("exec sleep 20"), b"", Duration::from_millis(200)).unwrap_err(), "took too long");
    }
}
