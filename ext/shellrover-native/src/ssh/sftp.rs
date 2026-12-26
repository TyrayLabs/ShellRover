//! Remote files over a session's SFTP channel: listing folders, changing
//! files, and copying them both ways with progress the user can cancel.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::{FileAttributes, StatusCode};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::events::{Emitter, SshEvent};

/// How much is read or written at a time while copying.
const CHUNK: usize = 256 * 1024;
/// How often a copy reports its progress.
const PROGRESS_EVERY: Duration = Duration::from_millis(150);

/// One entry of a remote folder.
#[derive(Clone, Debug, Default, nsh_core::prelude::JsObject)]
pub struct RemoteEntry {
    pub name: String,
    /// Its full path.
    pub path: String,
    /// `dir`, `file`, `link` or `other`.
    pub kind: String,
    /// Its size in bytes.
    pub size: f64,
    /// When it last changed, in seconds since 1970.
    pub mtime: f64,
    /// Its permission bits (`0o755`), without the file type.
    pub mode: u32,
    pub uid: u32,
    pub gid: u32,
}

/// A remote path below `dir`.
pub fn join(dir: &str, name: &str) -> String {
    if dir.ends_with('/') { format!("{dir}{name}") } else { format!("{dir}/{name}") }
}

/// An SFTP error in the user's words.
pub fn describe(error: &SftpError) -> String {
    match error {
        SftpError::Status(status) => match status.status_code {
            StatusCode::NoSuchFile => "文件或目录不存在".into(),
            StatusCode::PermissionDenied => "没有权限".into(),
            StatusCode::Failure if !status.error_message.is_empty() => status.error_message.clone(),
            _ => format!("{}：{}", status.status_code, status.error_message),
        },
        SftpError::Timeout => "服务器响应超时".into(),
        other => other.to_string(),
    }
}

fn entry(dir: &str, name: String, attrs: &FileAttributes) -> RemoteEntry {
    let file_type = attrs.file_type();
    let kind = if file_type.is_dir() {
        "dir"
    } else if file_type.is_symlink() {
        "link"
    } else if file_type.is_file() {
        "file"
    } else {
        "other"
    };
    RemoteEntry {
        path: join(dir, &name),
        name,
        kind: kind.into(),
        size: attrs.size.unwrap_or(0) as f64,
        mtime: attrs.mtime.unwrap_or(0) as f64,
        mode: attrs.permissions.unwrap_or(0) & 0o7777,
        uid: attrs.uid.unwrap_or(0),
        gid: attrs.gid.unwrap_or(0),
    }
}

/// The entries of the folder `path`, without `.` and `..`; a link to a folder counts as a folder.
pub async fn list(sftp: &SftpSession, path: &str) -> Result<Vec<RemoteEntry>, String> {
    let dir = sftp.read_dir(path).await.map_err(|e| describe(&e))?;
    let mut entries = Vec::new();
    for item in dir {
        let name = item.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let mut e = entry(path, name, &item.metadata());
        if e.kind == "link"
            && let Ok(target) = sftp.metadata(e.path.as_str()).await
            && target.file_type().is_dir()
        {
            e.kind = "dir".into();
        }
        entries.push(e);
    }
    Ok(entries)
}

pub async fn stat(sftp: &SftpSession, path: &str) -> Result<RemoteEntry, String> {
    let attrs = sftp.metadata(path).await.map_err(|e| describe(&e))?;
    let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
    let mut e = entry(if dir.is_empty() { "/" } else { dir }, name.to_owned(), &attrs);
    e.path = path.to_owned();
    Ok(e)
}

/// Changes the permission bits of `path`, keeping the rest of its attributes.
pub async fn chmod(sftp: &SftpSession, path: &str, mode: u32) -> Result<(), String> {
    let mut attrs = FileAttributes::empty();
    attrs.permissions = Some(mode & 0o7777);
    sftp.set_metadata(path, attrs).await.map_err(|e| describe(&e))
}

/// What copying a folder goes through, by path below it (`/` between names): its folders,
/// each before those inside it, and its files with their sizes.
#[derive(Default)]
struct FolderPlan {
    dirs: Vec<String>,
    files: Vec<(String, u64)>,
    total: u64,
}

impl FolderPlan {
    fn file(&mut self, path: String, size: u64) {
        self.total += size;
        self.files.push((path, size));
    }
}

/// `name` below the folder `rel` of a plan (`""` for its top).
fn below(rel: &str, name: &str) -> String {
    if rel.is_empty() { name.to_owned() } else { format!("{rel}/{name}") }
}

/// The local folder `root`'s plan. Links to files are copied as files; links to folders are
/// left out, so a link back up cannot copy forever.
async fn local_plan(root: &Path) -> Result<FolderPlan, String> {
    let mut plan = FolderPlan::default();
    let mut todo = vec![String::new()];
    while let Some(rel) = todo.pop() {
        let dir = root.join(&rel);
        let mut entries = tokio::fs::read_dir(&dir).await.map_err(|e| format!("读不到 {}：{e}", dir.display()))?;
        while let Some(entry) = entries.next_entry().await.map_err(|e| e.to_string())? {
            let path = below(&rel, &entry.file_name().to_string_lossy());
            let kind = entry.file_type().await.map_err(|e| e.to_string())?;
            if kind.is_dir() {
                plan.dirs.push(path.clone());
                todo.push(path);
            } else if kind.is_file() || kind.is_symlink() {
                match tokio::fs::metadata(entry.path()).await {
                    Ok(meta) if meta.is_file() => plan.file(path, meta.len()),
                    _ => {}
                }
            }
        }
    }
    Ok(plan)
}

/// The remote folder `root`'s plan, links as [`local_plan`] takes them.
async fn remote_plan(sftp: &SftpSession, root: &str) -> Result<FolderPlan, String> {
    let mut plan = FolderPlan::default();
    let mut todo = vec![String::new()];
    while let Some(rel) = todo.pop() {
        let dir = if rel.is_empty() { root.to_owned() } else { join(root, &rel) };
        let entries = sftp.read_dir(dir.as_str()).await.map_err(|e| format!("{dir}：{}", describe(&e)))?;
        for item in entries {
            let name = item.file_name();
            if name == "." || name == ".." {
                continue;
            }
            let path = below(&rel, &name);
            let attrs = item.metadata();
            let kind = attrs.file_type();
            if kind.is_dir() {
                plan.dirs.push(path.clone());
                todo.push(path);
            } else if kind.is_file() {
                plan.file(path, attrs.size.unwrap_or(0));
            } else if kind.is_symlink()
                && let Ok(target) = sftp.metadata(join(root, &path)).await
                && target.file_type().is_file()
            {
                plan.file(path, target.size.unwrap_or(0));
            }
        }
    }
    Ok(plan)
}

/// Makes the remote folder `path` unless it is there already.
async fn ensure_remote_dir(sftp: &SftpSession, path: &str) -> Result<(), String> {
    match sftp.metadata(path).await {
        Ok(attrs) if attrs.file_type().is_dir() => Ok(()),
        Ok(_) => Err(format!("{path} 已存在，但不是文件夹")),
        Err(_) => sftp.create_dir(path).await.map_err(|e| format!("无法创建 {path}：{}", describe(&e))),
    }
}

/// A copy in either direction, reporting to TSX as `transfer` events.
pub struct Transfer {
    pub id: String,
    pub cancelled: Arc<AtomicBool>,
    pub emitter: Emitter,
}

impl Transfer {
    fn report(&self, level: &str, bytes: u64, total: u64, text: Option<String>) {
        self.emitter.emit(SshEvent {
            kind: "transfer".into(),
            transfer_id: Some(self.id.clone()),
            level: Some(level.into()),
            bytes: Some(bytes as f64),
            total: Some(total as f64),
            text,
            ..Default::default()
        });
    }

    /// Copies `reader` into `writer`, reporting progress (`base` bytes copied before it, of
    /// `total`), until done or cancelled: `false` when cancelled.
    async fn pump<R, W>(&self, mut reader: R, mut writer: W, base: u64, total: u64) -> Result<bool, String>
    where
        R: tokio::io::AsyncRead + Unpin,
        W: tokio::io::AsyncWrite + Unpin,
    {
        let mut buffer = vec![0u8; CHUNK];
        let mut done: u64 = 0;
        let mut last = Instant::now();
        self.report("progress", base, total, None);
        loop {
            if self.cancelled.load(Ordering::Relaxed) {
                return Ok(false);
            }
            let n = reader.read(&mut buffer).await.map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            writer.write_all(&buffer[..n]).await.map_err(|e| e.to_string())?;
            done += n as u64;
            if last.elapsed() >= PROGRESS_EVERY {
                last = Instant::now();
                self.report("progress", base + done, total, None);
            }
        }
        writer.flush().await.map_err(|e| e.to_string())?;
        writer.shutdown().await.map_err(|e| e.to_string())?;
        Ok(true)
    }

    /// Uploads the local file or folder `local` to `remote`. A folder goes with everything in
    /// it, as one copy; a cancelled one stops after removing the file it was writing.
    pub async fn upload(self, sftp: Arc<SftpSession>, local: String, remote: String) {
        let result = async {
            let meta = tokio::fs::metadata(&local).await.map_err(|e| format!("读不到 {local}：{e}"))?;
            if meta.is_dir() {
                return self.upload_folder(&sftp, Path::new(&local), &remote).await;
            }
            let total = meta.len();
            let finished = self.upload_file(&sftp, Path::new(&local), &remote, 0, total).await?;
            Ok::<_, String>((finished, total))
        }
        .await;
        self.finish(result);
    }

    async fn upload_file(&self, sftp: &SftpSession, local: &Path, remote: &str, base: u64, total: u64) -> Result<bool, String> {
        let file = tokio::fs::File::open(local).await.map_err(|e| format!("读不到 {}：{e}", local.display()))?;
        let target = sftp.create(remote).await.map_err(|e| format!("{remote}：{}", describe(&e)))?;
        let finished = self.pump(file, target, base, total).await?;
        if !finished {
            let _ = sftp.remove_file(remote).await;
        }
        Ok(finished)
    }

    async fn upload_folder(&self, sftp: &SftpSession, root: &Path, remote: &str) -> Result<(bool, u64), String> {
        let plan = local_plan(root).await?;
        self.report("progress", 0, plan.total, None);
        ensure_remote_dir(sftp, remote).await?;
        for dir in &plan.dirs {
            ensure_remote_dir(sftp, &join(remote, dir)).await?;
        }
        let mut base = 0;
        for (path, size) in &plan.files {
            if !self.upload_file(sftp, &root.join(path), &join(remote, path), base, plan.total).await? {
                return Ok((false, plan.total));
            }
            base += size;
        }
        Ok((true, plan.total))
    }

    /// Downloads the remote file or folder `remote` to `local`, as [`Transfer::upload`] does the other way.
    pub async fn download(self, sftp: Arc<SftpSession>, remote: String, local: String) {
        let result = async {
            let attrs = sftp.metadata(remote.as_str()).await.map_err(|e| describe(&e))?;
            if attrs.file_type().is_dir() {
                return self.download_folder(&sftp, &remote, Path::new(&local)).await;
            }
            let total = attrs.size.unwrap_or(0);
            let finished = self.download_file(&sftp, &remote, Path::new(&local), 0, total).await?;
            Ok::<_, String>((finished, total))
        }
        .await;
        self.finish(result);
    }

    async fn download_file(&self, sftp: &SftpSession, remote: &str, local: &Path, base: u64, total: u64) -> Result<bool, String> {
        let source = sftp.open(remote).await.map_err(|e| format!("{remote}：{}", describe(&e)))?;
        let file = tokio::fs::File::create(local).await.map_err(|e| format!("无法写入 {}：{e}", local.display()))?;
        let finished = self.pump(source, file, base, total).await?;
        if !finished {
            let _ = tokio::fs::remove_file(local).await;
        }
        Ok(finished)
    }

    async fn download_folder(&self, sftp: &SftpSession, remote: &str, root: &Path) -> Result<(bool, u64), String> {
        let plan = remote_plan(sftp, remote).await?;
        self.report("progress", 0, plan.total, None);
        let made = |dir: &Path| {
            let dir = dir.to_path_buf();
            async move { tokio::fs::create_dir_all(&dir).await.map_err(|e| format!("无法创建 {}：{e}", dir.display())) }
        };
        made(root).await?;
        for dir in &plan.dirs {
            made(&root.join(dir)).await?;
        }
        let mut base = 0;
        for (path, size) in &plan.files {
            if !self.download_file(sftp, &join(remote, path), &root.join(path), base, plan.total).await? {
                return Ok((false, plan.total));
            }
            base += size;
        }
        Ok((true, plan.total))
    }

    fn finish(&self, result: Result<(bool, u64), String>) {
        match result {
            Ok((true, total)) => self.report("done", total, total, None),
            Ok((false, total)) => self.report("cancelled", 0, total, None),
            Err(e) => self.report("error", 0, 0, Some(e)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn plans_a_folder_with_its_folders_before_what_is_inside() {
        let root = tempfile::tempdir().unwrap();
        let at = |p: &str| root.path().join(p);
        std::fs::create_dir_all(at("target/classes/app")).unwrap();
        std::fs::create_dir_all(at("logs")).unwrap();
        std::fs::write(at("pom.xml"), b"12345").unwrap();
        std::fs::write(at("target/app.jar"), vec![0u8; 1000]).unwrap();
        std::fs::write(at("target/classes/app/Main.class"), vec![0u8; 20]).unwrap();

        let plan = local_plan(root.path()).await.unwrap();

        assert_eq!(plan.total, 1025);
        let mut files: Vec<_> = plan.files.iter().map(|(p, s)| (p.as_str(), *s)).collect();
        files.sort();
        assert_eq!(files, [("pom.xml", 5), ("target/app.jar", 1000), ("target/classes/app/Main.class", 20)]);
        let index = |d: &str| plan.dirs.iter().position(|x| x == d).unwrap();
        assert!(index("target") < index("target/classes"));
        assert!(index("target/classes") < index("target/classes/app"));
        assert!(plan.dirs.contains(&"logs".to_owned()));
    }
}
