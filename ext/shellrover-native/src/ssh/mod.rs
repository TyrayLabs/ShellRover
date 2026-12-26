//! SSH sessions for the terminal, the file panel and the server monitor.
//!
//! TSX makes an [`SshSession`], starts it with where to connect and a
//! listener, and hears [`events::SshEvent`]s as it goes: log lines, the
//! questions it needs answered (a new host key, a passphrase, a one-time
//! code), the terminal's output and how it ended. The connection itself
//! runs on a background task ([`connection::run`]); the session object only
//! passes messages to it.

pub mod agent;
pub mod auth;
pub mod connection;
pub mod events;
pub mod hostkey;
pub mod sftp;
pub mod text;

#[cfg(test)]
mod e2e_tests;

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use nsh_core::prelude::*;
use russh_sftp::client::SftpSession;
use tokio::sync::{mpsc, oneshot};

use connection::{Command, ConnectOptions, ExecOutput};
use events::{Emitter, Prompter, SshEvent, SshReply};
use sftp::{RemoteEntry, Transfer};

use crate::runtime::run;

/// One SSH connection: a shell (or none, for files and commands only).
#[class]
pub struct SshSession {
    commands: Option<mpsc::UnboundedSender<Command>>,
    replies: Option<mpsc::UnboundedSender<SshReply>>,
    emitter: Option<Emitter>,
    /// The SFTP channel, once a file operation opened it.
    sftp: Option<Arc<SftpSession>>,
    /// The copies running, by id, and their cancel flags.
    transfers: HashMap<String, Arc<AtomicBool>>,
}

#[class]
impl SshSession {
    /// A session not connected yet.
    pub fn new() -> Self {
        SshSession { commands: None, replies: None, emitter: None, sftp: None, transfers: HashMap::new() }
    }

    /// Starts connecting as `options` says; `onEvent` hears everything that
    /// happens until it closes. Resolves once the session has closed.
    ///
    /// # Rust
    ///
    /// The connection runs on the SSH runtime; this task, on the engine
    /// thread, passes its events to the listener as they come.
    pub async fn start(this: Instance<SshSession>, options: ConnectOptions, #[args(event)] on_event: Callback<SshEvent>) -> Result<(), String> {
        let mut events = this.with_mut(|s| {
            if s.commands.is_some() {
                return Err("这个会话已经开始了".to_owned());
            }
            let (event_tx, event_rx) = mpsc::unbounded_channel();
            let (command_tx, command_rx) = mpsc::unbounded_channel();
            let (reply_tx, reply_rx) = mpsc::unbounded_channel();
            let emitter = Emitter::new(event_tx);
            s.emitter = Some(emitter.clone());
            s.commands = Some(command_tx);
            s.replies = Some(reply_tx);
            crate::runtime::spawn(connection::run(options, Prompter::new(emitter, reply_rx), command_rx));
            Ok(event_rx)
        })?;
        while let Some(event) = events.recv().await {
            on_event.post(event);
        }
        Ok(())
    }

    /// Answers the question the last event asked.
    pub fn reply(&self, reply: SshReply) {
        if let Some(replies) = &self.replies {
            let _ = replies.send(reply);
        }
    }

    /// Sends what the user typed (or pasted) to the shell.
    pub fn write(&self, data: String) {
        self.send(Command::Write(data));
    }

    /// Tells the shell the terminal's new size in cells.
    pub fn resize(&self, cols: u32, rows: u32) {
        self.send(Command::Resize(cols, rows));
    }

    /// Runs `command` on the server, beside the shell; what it printed and its exit status.
    pub async fn exec(this: Instance<SshSession>, command: String) -> Result<ExecOutput, String> {
        let (reply, answer) = oneshot::channel();
        let sent = this.with(|s| s.commands.as_ref().map(|c| c.send(Command::Exec(command, reply)).is_ok()));
        if sent != Some(true) {
            return Err("会话没有连接".into());
        }
        answer.await.map_err(|_| "会话已断开".to_owned())?
    }

    /// The entries of the remote folder `path`.
    pub async fn list_dir(this: Instance<SshSession>, path: String) -> Result<Vec<RemoteEntry>, String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp::list(&sftp, &path).await }).await
    }

    /// What the remote `path` is.
    pub async fn stat(this: Instance<SshSession>, path: String) -> Result<RemoteEntry, String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp::stat(&sftp, &path).await }).await
    }

    /// `path` made absolute by the server (`.` is the user's home).
    pub async fn real_path(this: Instance<SshSession>, path: String) -> Result<String, String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp.canonicalize(path).await.map_err(|e| sftp::describe(&e)) }).await
    }

    /// Makes the remote folder `path`.
    pub async fn make_dir(this: Instance<SshSession>, path: String) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp.create_dir(path).await.map_err(|e| sftp::describe(&e)) }).await
    }

    /// Renames (or moves) the remote `from` to `to`.
    pub async fn rename(this: Instance<SshSession>, from: String, to: String) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp.rename(from, to).await.map_err(|e| sftp::describe(&e)) }).await
    }

    /// Removes a file (or an empty folder, with `dir`).
    pub async fn remove(this: Instance<SshSession>, path: String, dir: bool) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        run(async move {
            let result = if dir { sftp.remove_dir(path).await } else { sftp.remove_file(path).await };
            result.map_err(|e| sftp::describe(&e))
        })
        .await
    }

    /// Sets the permission bits of `path` (`0o755`).
    pub async fn chmod(this: Instance<SshSession>, path: String, mode: u32) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        run(async move { sftp::chmod(&sftp, &path, mode).await }).await
    }

    /// Starts uploading the local file `local` to `remote`; `transfer` events with `id` report it.
    pub async fn upload(this: Instance<SshSession>, id: String, local: String, remote: String) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        let transfer = Self::transfer(&this, id)?;
        crate::runtime::spawn(transfer.upload(sftp, local, remote));
        Ok(())
    }

    /// Starts downloading `remote` to the local file `local`; `transfer` events with `id` report it.
    pub async fn download(this: Instance<SshSession>, id: String, remote: String, local: String) -> Result<(), String> {
        let sftp = Self::sftp(&this).await?;
        let transfer = Self::transfer(&this, id)?;
        crate::runtime::spawn(transfer.download(sftp, remote, local));
        Ok(())
    }

    /// Stops the copy `id`; what it wrote so far is removed.
    pub fn cancel_transfer(&mut self, id: String) {
        if let Some(flag) = self.transfers.remove(&id) {
            flag.store(true, Ordering::Relaxed);
        }
    }

    /// Disconnects, giving up any question still open.
    pub fn close(&mut self) {
        self.reply(SshReply { cancel: true, ..Default::default() });
        self.send(Command::Close);
    }

    /// The session's SFTP channel, opened the first time it is needed.
    async fn sftp(this: &Instance<SshSession>) -> Result<Arc<SftpSession>, String> {
        if let Some(sftp) = this.with(|s| s.sftp.clone()) {
            return Ok(sftp);
        }
        let (reply, answer) = oneshot::channel();
        let sent = this.with(|s| s.commands.as_ref().map(|c| c.send(Command::OpenSftp(reply)).is_ok()));
        if sent != Some(true) {
            return Err("会话没有连接".into());
        }
        let sftp = answer.await.map_err(|_| "会话已断开".to_owned())??;
        this.with_mut(|s| s.sftp = Some(sftp.clone()));
        Ok(sftp)
    }

    fn transfer(this: &Instance<SshSession>, id: String) -> Result<Transfer, String> {
        let cancelled = Arc::new(AtomicBool::new(false));
        let emitter = this.with_mut(|s| {
            s.transfers.insert(id.clone(), cancelled.clone());
            s.emitter.clone()
        });
        let emitter = emitter.ok_or("会话没有连接")?;
        Ok(Transfer { id, cancelled, emitter })
    }

    fn send(&self, command: Command) {
        if let Some(commands) = &self.commands {
            let _ = commands.send(command);
        }
    }
}
