//! A session from start to end against an SSH server run in the test: the
//! first connection's host key question, signing in with a password, the
//! shell both ways, a command beside it, and a second connection that finds
//! the key in known_hosts. known_hosts is a file of the test's own.

use std::sync::Arc;
use std::time::Duration;

use rand_core::OsRng;
use russh::keys::{Algorithm, PrivateKey};
use russh::server::{self, Auth, Msg, Server as _, Session};
use russh::{Channel, ChannelId, CryptoVec};
use tokio::net::TcpListener;
use tokio::sync::mpsc;
use tokio::time::timeout;

use super::auth::SshTarget;
use super::connection::{self, Command, ConnectOptions};
use super::events::{Emitter, Prompter, SshEvent, SshReply};
use super::hostkey::KNOWN_HOSTS_ENV;

const USER: &str = "tester";
const PASSWORD: &str = "secret";
const GREETING: &str = "welcome to the test server\r\n";

/// A server that takes one password, greets the shell, echoes what it is
/// sent and answers commands with `ran: <command>`.
#[derive(Clone)]
struct TestServer;

impl server::Server for TestServer {
    type Handler = Self;
    fn new_client(&mut self, _: Option<std::net::SocketAddr>) -> Self {
        self.clone()
    }
}

impl server::Handler for TestServer {
    type Error = russh::Error;

    async fn auth_password(&mut self, user: &str, password: &str) -> Result<Auth, Self::Error> {
        Ok(if user == USER && password == PASSWORD { Auth::Accept } else { Auth::reject() })
    }

    async fn channel_open_session(&mut self, _: Channel<Msg>, _: &mut Session) -> Result<bool, Self::Error> {
        Ok(true)
    }

    async fn pty_request(
        &mut self,
        channel: ChannelId,
        _: &str,
        _: u32,
        _: u32,
        _: u32,
        _: u32,
        _: &[(russh::Pty, u32)],
        session: &mut Session,
    ) -> Result<(), Self::Error> {
        session.channel_success(channel)
    }

    async fn shell_request(&mut self, channel: ChannelId, session: &mut Session) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        session.data(channel, CryptoVec::from(GREETING))
    }

    async fn data(&mut self, channel: ChannelId, data: &[u8], session: &mut Session) -> Result<(), Self::Error> {
        session.data(channel, CryptoVec::from(format!("echo:{}", String::from_utf8_lossy(data))))
    }

    async fn exec_request(&mut self, channel: ChannelId, data: &[u8], session: &mut Session) -> Result<(), Self::Error> {
        session.channel_success(channel)?;
        session.data(channel, CryptoVec::from(format!("ran: {}", String::from_utf8_lossy(data))))?;
        session.exit_status_request(channel, 0)?;
        session.eof(channel)?;
        session.close(channel)
    }
}

/// Starts the server on a free local port.
async fn start_server() -> u16 {
    let config = Arc::new(server::Config {
        keys: vec![PrivateKey::random(&mut OsRng, Algorithm::Ed25519).unwrap()],
        auth_rejection_time: Duration::from_millis(10),
        auth_rejection_time_initial: Some(Duration::ZERO),
        ..Default::default()
    });
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let _ = TestServer.run_on_socket(config, &listener).await;
    });
    port
}

/// A session's ends: its events, and the way to answer and command it.
struct Client {
    events: mpsc::UnboundedReceiver<SshEvent>,
    replies: mpsc::UnboundedSender<SshReply>,
    commands: mpsc::UnboundedSender<Command>,
}

impl Client {
    fn connect(port: u16, password: &str) -> Self {
        let (event_tx, events) = mpsc::unbounded_channel();
        let (replies, reply_rx) = mpsc::unbounded_channel();
        let (commands, command_rx) = mpsc::unbounded_channel();
        let options = ConnectOptions {
            target: SshTarget {
                host: "127.0.0.1".into(),
                port: port.into(),
                user: USER.into(),
                auth: "password".into(),
                password: Some(password.into()),
                ..Default::default()
            },
            shell: true,
            cols: 80,
            rows: 24,
            term: "xterm-256color".into(),
            encoding: "UTF-8".into(),
            keepalive_seconds: 30,
            timeout_seconds: 5,
            block_changed_host_keys: true,
            ..Default::default()
        };
        tokio::spawn(connection::run(options, Prompter::new(Emitter::new(event_tx), reply_rx), command_rx));
        Client { events, replies, commands }
    }

    /// The next event that is not a log line or a latency sample.
    async fn next(&mut self) -> SshEvent {
        loop {
            let event = timeout(Duration::from_secs(10), self.events.recv()).await.expect("no event in 10 s").expect("session gone");
            if event.kind != "log" && event.kind != "latency" {
                return event;
            }
        }
    }

    /// Output until it holds `text`.
    async fn output_until(&mut self, text: &str) -> String {
        let mut seen = String::new();
        while !seen.contains(text) {
            let event = self.next().await;
            assert_eq!(event.kind, "data", "waiting for {text:?}, got {event:?}");
            seen.push_str(&event.text.unwrap_or_default());
        }
        seen
    }
}

#[tokio::test]
async fn a_session_from_first_connection_to_close() {
    let dir = tempfile::tempdir().unwrap();
    let known_hosts = dir.path().join("known_hosts");
    // SAFETY: the only test that reads this variable, set before any session starts.
    unsafe { std::env::set_var(KNOWN_HOSTS_ENV, &known_hosts) };
    let port = start_server().await;

    // First connection: the key is new, the user is asked, then signed in.
    let mut client = Client::connect(port, PASSWORD);
    let question = client.next().await;
    assert_eq!(question.kind, "hostKey");
    let info = question.host_key.unwrap();
    assert_eq!(info.status, "unknown");
    assert_eq!(info.algorithm, "ED25519");
    assert!(info.fingerprint.starts_with("SHA256:"));
    assert!(info.randomart.contains("[ED25519 256]"));
    client.replies.send(SshReply { accept: true, ..Default::default() }).unwrap();

    let ready = client.next().await;
    assert_eq!(ready.kind, "ready", "{ready:?}");
    assert_eq!(ready.algorithm.as_deref(), Some("ED25519"));
    client.output_until("welcome to the test server").await;
    let saved = std::fs::read_to_string(&known_hosts).unwrap();
    assert!(saved.contains(&format!("[127.0.0.1]:{port}")), "{saved}");

    // The shell both ways, and a command beside it.
    client.commands.send(Command::Write("ping".into())).unwrap();
    client.output_until("echo:ping").await;
    let (reply, answer) = tokio::sync::oneshot::channel();
    client.commands.send(Command::Exec("uptime".into(), reply)).unwrap();
    let out = timeout(Duration::from_secs(10), answer).await.unwrap().unwrap().unwrap();
    assert_eq!(out.stdout, "ran: uptime");
    assert_eq!(out.code, Some(0));

    client.commands.send(Command::Close).unwrap();
    let closed = client.next().await;
    assert_eq!(closed.kind, "closed");
    assert_eq!(closed.level.as_deref(), Some("info"));

    // Second connection: known_hosts vouches for the key, no question.
    let mut again = Client::connect(port, PASSWORD);
    assert_eq!(again.next().await.kind, "ready");
    again.commands.send(Command::Close).unwrap();

    // A wrong password: the user is asked for the right one; giving up ends it.
    let mut wrong = Client::connect(port, "nope");
    let ask = wrong.next().await;
    assert_eq!(ask.kind, "password", "{ask:?}");
    assert_eq!(ask.attempt, Some(2));
    wrong.replies.send(SshReply { cancel: true, ..Default::default() }).unwrap();
    let closed = wrong.next().await;
    assert_eq!(closed.kind, "closed");
    assert_eq!(closed.text.as_deref(), Some("已取消连接"));
}
