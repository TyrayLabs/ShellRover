//! The system's dialogs and file manager, for what TSX cannot reach by
//! itself: a file picker that answers with the file's path.

use nsh_core::prelude::*;

/// A local file's size and age.
#[derive(Clone, Debug, Default, JsObject)]
pub struct LocalStat {
    pub size: f64,
    /// When it last changed, in seconds since 1970.
    pub mtime: f64,
    pub dir: bool,
}

/// The system's file dialogs and file manager.
#[module]
pub struct Dialogs;

#[module]
impl Dialogs {
    /// Asks the user for one file, starting in `directory` when given; its
    /// path, or `null` when the user cancelled.
    pub async fn pick_file(title: String, directory: Option<String>) -> Result<Option<String>, String> {
        let mut dialog = file_dialog().title(title);
        if let Some(directory) = directory {
            dialog = dialog.directory(directory);
        }
        let picked = dialog.open_file().await?;
        Ok(picked.map(|path| path.to_string_lossy().into_owned()))
    }

    /// Asks the user for files to upload; their paths (none when cancelled).
    pub async fn pick_files(title: String) -> Result<Vec<String>, String> {
        let picked = file_dialog().title(title).open_files().await?;
        Ok(picked.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
    }

    /// Asks the user for a folder; its path, or `null` when cancelled.
    pub async fn pick_folder(title: String) -> Result<Option<String>, String> {
        let picked = file_dialog().title(title).open_folder().await?;
        Ok(picked.map(|p| p.to_string_lossy().into_owned()))
    }

    /// Asks the user where to save a file, suggesting `file_name` in
    /// `directory`; the path chosen, or `null` when cancelled. The file is not
    /// created.
    pub async fn pick_save_path(title: String, file_name: String, directory: Option<String>) -> Result<Option<String>, String> {
        let mut dialog = file_dialog().title(title).file_name(file_name);
        if let Some(directory) = directory {
            dialog = dialog.directory(directory);
        }
        let picked = dialog.save_file().await?;
        Ok(picked.map(|path| path.to_string_lossy().into_owned()))
    }

    /// The user's Downloads folder.
    pub fn downloads_dir() -> String {
        dirs::download_dir().or_else(dirs::home_dir).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// What the local `path` is: its size and when it changed (seconds), `null` when it does not exist.
    pub async fn local_stat(path: String) -> Result<Option<LocalStat>, String> {
        blocking(move || match std::fs::metadata(&path) {
            Ok(meta) => Ok(Some(LocalStat {
                size: meta.len() as f64,
                mtime: meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as f64)
                    .unwrap_or(0.0),
                dir: meta.is_dir(),
            })),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Shows `path` selected in File Explorer.
    pub async fn reveal_path(path: String) -> Result<(), String> {
        reveal_path(path).await
    }

    /// Opens `path` with its default app (a folder in File Explorer).
    pub async fn open_path(path: String) -> Result<(), String> {
        open_path(path).await
    }
}
