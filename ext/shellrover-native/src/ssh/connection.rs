//! One session's connection, run on a background task: reaching the server
//! (through a jump host when there is one), checking its key, signing in,
//! then the shell, moving bytes both ways until either side closes.

use std::sync::Arc;
use std::time::{Duration, Instant};

use russh::client::{self, Handle};
use russh::keys::PublicKey;
use russh::{ChannelMsg, Disconnect};
use russh_sftp::client::SftpSession;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot};
use tokio::time::timeout;

use super::auth::{AuthFailure, SshTarget, authenticate};
use super::events::{Prompter, SshEvent};
use super::hostkey::{self, HostKeyPolicy};
use super::text::TextCodec;

/// How often the round trip to the server is measured for the status bar.
const LATENCY_EVERY: Duration = Duration::from_secs(5);
/// How many keepalives may go unanswered before the connection counts as lost.
const KEEPALIVE_MAX_MISSED: usize = 3;

/// How to open a session.
#[derive(Clone, Debug, Default, nsh_core::prelude::JsObject)]
pub struct ConnectOptions {
    /// The server to reach.
    pub target: SshTarget,
    /// The jump host to go through first, if any.
    pub jump: Option<SshTarget>,
    /// Open a shell (false: only the connection, for files and commands).
    #[prop(default = true)]
    pub shell: bool,
    /// The terminal's size in cells.
    #[prop(default = 80)]
    pub cols: u32,
    #[prop(default = 24)]
    pub rows: u32,
    /// `TERM` (`xterm-256color`).
    pub term: String,
    /// The text encoding of the terminal (`UTF-8`, `GBK` …).
    pub encoding: String,
    /// Seconds between keepalives.
    #[prop(default = 30)]
    pub keepalive_seconds: u32,
    /// Seconds to wait for a server to answer when connecting.
    #[prop(default = 15)]
    pub timeout_seconds: u32,
    /// Trust servers seen for the first time without asking.
    #[prop(default)]
    pub accept_unknown_hosts: bool,
    /// Stop and ask when a server's key changed.
    #[prop(default = true)]
    pub block_changed_host_keys: bool,
}

/// What a command run on the server gave.
#[derive(Clone, Debug, Default, nsh_core::prelude::JsObject)]
pub struct ExecOutput {
    /// Its exit status (`null` when it ended without one).
    pub code: Option<u32>,
    pub stdout: String,
    pub stderr: String,
}

/// What TSX asks a running session to do.
pub enum Command {
    Write(String),
    Resize(u32, u32),
    Exec(String, oneshot::Sender<Result<ExecOutput, String>>),
    /// Opens the session's SFTP channel (once; TSX keeps it).
    OpenSftp(oneshot::Sender<Result<Arc<SftpSession>, String>>),
    Close,
}

/// Checks the server's key; the rest of the protocol's events are russh's defaults.
struct ClientHandler {
    host: String,
    port: u16,
    hop: String,
    policy: HostKeyPolicy,
    prompter: Prompter,
    /// The algorithm of the key the server showed, for the status bar.
    key_algorithm: Arc<std::sync::Mutex<Option<String>>>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKey) -> Result<bool, Self::Error> {
        *self.key_algorithm.lock().unwrap() = Some(hostkey::algorithm_label(key));
        Ok(hostkey::verify(&self.host, self.port, key, self.policy, &self.prompter, &self.hop).await)
    }
}

/// Why a session ended badly.
enum Failure {
    Auth(AuthFailure),
    Error(String),
}

impl From<AuthFailure> for Failure {
    fn from(e: AuthFailure) -> Self {
        Failure::Auth(e)
    }
}

impl From<russh::Error> for Failure {
    fn from(e: russh::Error) -> Self {
        Failure::Error(describe(&e))
    }
}

/// Runs the session to its end and reports how it ended.
pub async fn run(options: ConnectOptions, prompter: Prompter, mut commands: mpsc::UnboundedReceiver<Command>) {
    let emitter = prompter.emitter.clone();
    let hop = options.target.host.clone();
    let (text, level) = match session(&options, &prompter, &mut commands).await {
        Ok(text) => (text, "info"),
        Err(Failure::Auth(AuthFailure::Cancelled)) => ("已取消连接".to_owned(), "info"),
        Err(Failure::Auth(AuthFailure::Refused { tried, methods, message })) => {
            emitter.log(&hop, "error", message.clone());
            emitter.emit(SshEvent {
                kind: "authFailed".into(),
                hop: Some(hop.clone()),
                text: Some(message.clone()),
                tried: Some(tried),
                methods: Some(methods),
                ..Default::default()
            });
            (message, "error")
        }
        Err(Failure::Auth(AuthFailure::Error(text)) | Failure::Error(text)) => {
            emitter.log(&hop, "error", text.clone());
            (text, "error")
        }
    };
    emitter.emit(SshEvent { kind: "closed".into(), hop: Some(hop), text: Some(text), level: Some(level.into()), ..Default::default() });
}

async fn session(options: &ConnectOptions, prompter: &Prompter, commands: &mut mpsc::UnboundedReceiver<Command>) -> Result<String, Failure> {
    let emitter = &prompter.emitter;
    let target = &options.target;
    let config = Arc::new(client::Config {
        keepalive_interval: Some(Duration::from_secs(options.keepalive_seconds.max(5).into())),
        keepalive_max: KEEPALIVE_MAX_MISSED,
        inactivity_timeout: None,
        ..Default::default()
    });
    let policy = HostKeyPolicy { accept_unknown: options.accept_unknown_hosts, block_changed: options.block_changed_host_keys };
    let wait = Duration::from_secs(options.timeout_seconds.max(3).into());
    let key_algorithm = Arc::new(std::sync::Mutex::new(None));
    let handler = |t: &SshTarget| ClientHandler {
        host: t.host.clone(),
        port: t.port(),
        hop: t.host.clone(),
        policy,
        prompter: prompter.clone(),
        key_algorithm: key_algorithm.clone(),
    };

    emitter.log(&target.host, "info", format!("正在连接 {}（{}:{}）…", target.host, target.host, target.port()));

    // Through the jump host: sign in there, then tunnel to the target.
    let mut _jump: Option<Handle<ClientHandler>> = None;
    let mut handle = if let Some(jump) = &options.jump {
        let mut jump_handle = open(TcpStream::connect((jump.host.as_str(), jump.port())), config.clone(), handler(jump), wait, &jump.host).await?;
        authenticate(&mut jump_handle, jump, prompter, &jump.host).await?;
        let channel = jump_handle.channel_open_direct_tcpip(target.host.clone(), target.port, "127.0.0.1", 0).await?;
        emitter.log(&target.host, "ok", format!("经由跳板机 {}（{}:{}）建立隧道", jump.host, jump.host, jump.port()));
        let tunnel = channel.into_stream();
        _jump = Some(jump_handle);
        open(async { Ok::<_, std::io::Error>(tunnel) }, config, handler(target), wait, &target.host).await?
    } else {
        open(TcpStream::connect((target.host.as_str(), target.port())), config, handler(target), wait, &target.host).await?
    };

    authenticate(&mut handle, target, prompter, &target.host).await?;
    emitter.log(&target.host, "ok", format!("已作为 {} 登录", target.user));
    let algorithm = key_algorithm.lock().unwrap().clone();
    let handle = Arc::new(handle);

    let mut codec = TextCodec::new(&options.encoding);
    let mut channel = if options.shell {
        let channel = handle.channel_open_session().await?;
        let term = if options.term.is_empty() { "xterm-256color" } else { &options.term };
        channel.request_pty(true, term, options.cols, options.rows, 0, 0, &[]).await?;
        channel.request_shell(true).await?;
        Some(channel)
    } else {
        None
    };
    emitter.emit(SshEvent { kind: "ready".into(), hop: Some(target.host.clone()), algorithm, ..Default::default() });

    let mut latency = tokio::time::interval(LATENCY_EVERY);
    loop {
        tokio::select! {
            message = async { channel.as_mut()?.wait().await }, if channel.is_some() => match message {
                Some(ChannelMsg::Data { data }) | Some(ChannelMsg::ExtendedData { data, .. }) => emitter.data(codec.decode(&data)),
                Some(ChannelMsg::ExitStatus { exit_status }) => emitter.log(&target.host, "info", format!("shell 已退出（状态 {exit_status}）")),
                Some(ChannelMsg::Eof | ChannelMsg::Close) | None => break,
                Some(_) => {}
            },
            command = commands.recv() => match command {
                Some(Command::Write(text)) => if let Some(channel) = &channel {
                    channel.data(&codec.encode(&text)[..]).await?;
                },
                Some(Command::Resize(cols, rows)) => if let Some(channel) = &channel {
                    channel.window_change(cols, rows, 0, 0).await?;
                },
                Some(Command::Exec(command, reply)) => {
                    let handle = handle.clone();
                    tokio::spawn(async move { let _ = reply.send(exec(&handle, &command).await); });
                }
                Some(Command::OpenSftp(reply)) => {
                    let handle = handle.clone();
                    tokio::spawn(async move { let _ = reply.send(open_sftp(&handle).await); });
                }
                Some(Command::Close) | None => {
                    let _ = handle.disconnect(Disconnect::ByApplication, "", "zh-CN").await;
                    return Ok("已断开".into());
                }
            },
            _ = latency.tick() => {
                if handle.is_closed() { break; }
                let started = Instant::now();
                if timeout(wait, handle.send_ping()).await.is_ok() {
                    let ms = started.elapsed().as_millis().min(u32::MAX as u128) as u32;
                    emitter.emit(SshEvent { kind: "latency".into(), latency_ms: Some(ms), ..Default::default() });
                }
            }
        }
    }
    if handle.is_closed() {
        Err(Failure::Error("连接已断开：服务器没有响应或网络中断".into()))
    } else {
        let _ = handle.disconnect(Disconnect::ByApplication, "", "zh-CN").await;
        Ok("会话已结束".into())
    }
}

/// Reaches a server over `stream` and does the SSH handshake, within `wait`.
async fn open<S, F>(stream: F, config: Arc<client::Config>, handler: ClientHandler, wait: Duration, hop: &str) -> Result<Handle<ClientHandler>, Failure>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
    F: std::future::Future<Output = std::io::Result<S>>,
{
    let late = || Failure::Error(format!("连接 {hop} 超时：{} 秒内没有响应", wait.as_secs()));
    let stream = timeout(wait, stream).await.map_err(|_| late())?.map_err(|e| Failure::Error(format!("连不上 {hop}：{e}")))?;
    // The handshake waits for the user while a host key is confirmed, so it has no deadline.
    client::connect_stream(config, stream, handler).await.map_err(Failure::from)
}

/// Opens an SFTP channel beside the shell.
async fn open_sftp(handle: &Handle<ClientHandler>) -> Result<Arc<SftpSession>, String> {
    let channel = handle.channel_open_session().await.map_err(|e| describe(&e))?;
    channel.request_subsystem(true, "sftp").await.map_err(|e| describe(&e))?;
    let sftp = SftpSession::new(channel.into_stream()).await.map_err(|e| format!("服务器没有开启 SFTP：{e}"))?;
    Ok(Arc::new(sftp))
}

/// Runs `command` in a channel of its own and collects what it printed.
async fn exec(handle: &Handle<ClientHandler>, command: &str) -> Result<ExecOutput, String> {
    let mut channel = handle.channel_open_session().await.map_err(|e| describe(&e))?;
    channel.exec(true, command).await.map_err(|e| describe(&e))?;
    let mut out = ExecOutput::default();
    let (mut stdout, mut stderr) = (Vec::new(), Vec::new());
    while let Some(message) = channel.wait().await {
        match message {
            ChannelMsg::Data { data } => stdout.extend_from_slice(&data),
            ChannelMsg::ExtendedData { data, .. } => stderr.extend_from_slice(&data),
            ChannelMsg::ExitStatus { exit_status } => out.code = Some(exit_status),
            ChannelMsg::Close => break,
            _ => {}
        }
    }
    out.stdout = String::from_utf8_lossy(&stdout).into_owned();
    out.stderr = String::from_utf8_lossy(&stderr).into_owned();
    Ok(out)
}

/// A russh error in the user's words.
fn describe(error: &russh::Error) -> String {
    match error {
        russh::Error::Disconnect => "服务器断开了连接".into(),
        russh::Error::ConnectionTimeout | russh::Error::KeepaliveTimeout => "连接已断开：服务器没有响应".into(),
        russh::Error::UnknownKey => "主机指纹未被信任，已取消连接".into(),
        russh::Error::IO(e) => format!("网络错误：{e}"),
        other => other.to_string(),
    }
}
