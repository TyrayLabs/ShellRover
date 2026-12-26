//! The app's configuration files: JSON text kept in `%APPDATA%\ShellRover`
//! (the platform's config directory elsewhere). TSX owns what the files
//! hold; this module only finds the directory and reads and writes whole
//! files, each write atomic (a temporary file renamed over the old one).
//! The pictures the user picks for the app are kept there too.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use nsh_core::prelude::*;

/// The folder's name inside the platform's config directory.
const APP_DIR: &str = "ShellRover";

/// The app's configuration files.
#[module]
pub struct Config;

#[module]
impl Config {
    /// The folder the configuration lives in, created when missing.
    pub fn dir() -> Result<String, String> {
        let dir = config_dir()?;
        Ok(dir.to_string_lossy().into_owned())
    }

    /// The text of the file `name` (`hosts.json`); `null` when it does not exist yet.
    pub async fn read(name: String) -> Result<Option<String>, String> {
        let path = file_path(&name)?;
        run_blocking(move || read_text(&path)).await
    }

    /// Replaces the file `name` with `text`, atomically.
    pub async fn write(name: String, text: String) -> Result<(), String> {
        let path = file_path(&name)?;
        run_blocking(move || write_atomic(&path, text.as_bytes()).map_err(|e| e.to_string())).await
    }

    /// Keeps a copy of a file that could not be read as `name.bad.json`, so a
    /// fresh default written over it loses nothing.
    pub async fn quarantine(name: String) -> Result<(), String> {
        let path = file_path(&name)?;
        run_blocking(move || {
            let bad = path.with_extension("bad.json");
            fs::copy(&path, bad).map(|_| ()).map_err(|e| e.to_string())
        })
        .await
    }

    /// Keeps a picture as the file `name` (`terminal-background-1.png`); its path.
    pub async fn save_picture(name: String, bytes: Vec<u8>) -> Result<String, String> {
        if !is_picture_name(&name) {
            return Err(format!("图片文件名不合法：{name}"));
        }
        let path = config_dir()?.join(name);
        run_blocking(move || {
            write_atomic(&path, &bytes).map_err(|e| e.to_string())?;
            Ok(path.to_string_lossy().into_owned())
        })
        .await
    }

    /// Deletes the picture at `path` when `save_picture` made it: any other file is left alone, one already gone is fine.
    pub async fn delete_picture(path: String) -> Result<(), String> {
        let dir = config_dir()?;
        run_blocking(move || delete_picture_in(&dir, Path::new(&path))).await
    }
}

fn delete_picture_in(dir: &Path, path: &Path) -> Result<(), String> {
    let ours = path.parent() == Some(dir)
        && path.file_name().and_then(|n| n.to_str()).is_some_and(is_picture_name);
    if !ours {
        return Ok(());
    }
    match fs::remove_file(path) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(format!("删除 {} 失败：{e}", path.display())),
        _ => Ok(()),
    }
}

/// `%APPDATA%\ShellRover`, created when missing.
pub(crate) fn config_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or("没有找到系统的配置目录")?;
    let dir = base.join(APP_DIR);
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建配置目录 {}：{e}", dir.display()))?;
    Ok(dir)
}

/// The path of the config file `name`, refusing any name that is not a
/// plain `lowercase-name.json` (no folders, no `..`).
fn file_path(name: &str) -> Result<PathBuf, String> {
    if !is_plain_json_name(name) {
        return Err(format!("配置文件名不合法：{name}"));
    }
    Ok(config_dir()?.join(name))
}

fn is_plain_json_name(name: &str) -> bool {
    name.strip_suffix(".json").is_some_and(is_plain_stem)
}

fn is_picture_name(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(stem, ending)| {
        is_plain_stem(stem) && ["png", "jpg", "webp", "gif", "img"].contains(&ending)
    })
}

fn is_plain_stem(stem: &str) -> bool {
    !stem.is_empty()
        && stem
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn read_text(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("读取 {} 失败：{e}", path.display())),
    }
}

/// Writes `bytes` to a temporary file beside `path`, flushes it to disk and
/// renames it over `path`, so a crash leaves either the old file or the new.
pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let tmp = path.with_extension("tmp");
    {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)
}

/// Runs `f` on a blocking thread and flattens a panic into an error.
async fn run_blocking<R: Send + 'static>(
    f: impl FnOnce() -> Result<R, String> + Send + 'static,
) -> Result<R, String> {
    blocking(f).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_names_only() {
        assert!(is_plain_json_name("hosts.json"));
        assert!(is_plain_json_name("known-hosts-2.json"));
        assert!(!is_plain_json_name("../hosts.json"));
        assert!(!is_plain_json_name("a/b.json"));
        assert!(!is_plain_json_name("Hosts.json"));
        assert!(!is_plain_json_name(".json"));
        assert!(!is_plain_json_name("hosts.txt"));
    }

    #[test]
    fn only_its_own_pictures_are_deleted() {
        assert!(is_picture_name("terminal-background-1.png"));
        assert!(!is_picture_name("hosts.json"));
        assert!(!is_picture_name("../a.png"));
        let dir = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        let picture = dir.path().join("a-1.png");
        let kept = [dir.path().join("hosts.json"), other.path().join("a-1.png")];
        for file in kept.iter().chain([&picture]) {
            fs::write(file, b"x").unwrap();
            delete_picture_in(dir.path(), file).unwrap();
        }
        assert!(!picture.exists());
        assert!(kept.iter().all(|file| file.exists()));
        delete_picture_in(dir.path(), &picture).unwrap();
    }

    #[test]
    fn atomic_write_replaces_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.json");
        write_atomic(&path, b"{\"v\":1}").unwrap();
        write_atomic(&path, b"{\"v\":2}").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"v\":2}");
        assert!(!path.with_extension("tmp").exists());
    }
}
