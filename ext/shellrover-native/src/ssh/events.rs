//! What a session tells TSX as it goes ([`SshEvent`]), what TSX answers
//! when it is asked something ([`SshReply`]), and the two ends the
//! connection's task uses for them.

use std::sync::Arc;

use nsh_core::prelude::*;
use tokio::sync::{Mutex, mpsc};

/// One thing that happened in a session. `kind` says which, and which of
/// the other fields are set:
///
/// - `log`: a line of the connection's progress (`text`, `level`: `info`, `ok`, `warn`, `error`);
/// - `hostKey`: the server's key needs the user's word (`hostKey`); answer with `reply`;
/// - `passphrase`: a private key is locked (`keyPath`, `attempt`); answer with its passphrase;
/// - `password`: the server wants a password (`attempt`); answer with it;
/// - `prompts`: the server asks questions, as two-factor sign-ins do (`name`, `text`, `prompts`);
/// - `authFailed`: no way of signing in worked (`tried`, `methods`, `text`);
/// - `ready`: the shell is open (`algorithm`, the host key's);
/// - `data`: the terminal's output (`text`);
/// - `latency`: a round trip to the server took `latencyMs`;
/// - `transfer`: a copy's progress (`transferId`, `bytes`, `total`; `level`:
///   `progress`, `done`, `cancelled` or `error` with `text`);
/// - `closed`: the session ended (`text`: why; `level` `error` when it failed).
///
/// `hop` names the server it concerns: the jump host's address while
/// going through one, else the target's.
#[derive(Clone, Debug, Default, JsObject)]
pub struct SshEvent {
    /// Which event it is.
    pub kind: String,
    /// The server it concerns.
    pub hop: Option<String>,
    /// Its text: a log line, output, a reason.
    pub text: Option<String>,
    /// How a log line or a close went: `info`, `ok`, `warn` or `error`.
    pub level: Option<String>,
    /// The server key to confirm.
    pub host_key: Option<HostKeyInfo>,
    /// The private key that is locked.
    pub key_path: Option<String>,
    /// Which try this is, from 1.
    pub attempt: Option<u32>,
    /// The title of the server's questions.
    pub name: Option<String>,
    /// The server's questions.
    pub prompts: Option<Vec<PromptInfo>>,
    /// The ways of signing in tried, as the user knows them (`id_ed25519`, `密码`).
    pub tried: Option<Vec<String>>,
    /// The ways the server still accepts (`publickey`, `password`, `keyboard-interactive`).
    pub methods: Option<Vec<String>>,
    /// The host key's algorithm (`ED25519`).
    pub algorithm: Option<String>,
    /// A round trip's time, in milliseconds.
    pub latency_ms: Option<u32>,
    /// The copy a `transfer` event is about.
    pub transfer_id: Option<String>,
    /// Bytes copied so far.
    pub bytes: Option<f64>,
    /// Bytes to copy in all.
    pub total: Option<f64>,
}

/// A server key the user is asked to trust.
#[derive(Clone, Debug, Default, JsObject)]
pub struct HostKeyInfo {
    /// `unknown` (first connection) or `changed` (it differs from known_hosts).
    pub status: String,
    /// `host:port`.
    pub address: String,
    /// The algorithm, as people say it (`ED25519`, `RSA`, `ECDSA`).
    pub algorithm: String,
    /// `SHA256:…` of the key received.
    pub fingerprint: String,
    /// The OpenSSH "randomart" picture of the fingerprint, one line per row.
    pub randomart: String,
    /// `SHA256:…` of the key known_hosts has, when it changed.
    pub saved_fingerprint: Option<String>,
    /// The algorithm of the key known_hosts has, when it changed.
    pub saved_algorithm: Option<String>,
    /// The known_hosts line the old key is on, when it changed.
    pub saved_line: Option<u32>,
}

/// One question of the server's.
#[derive(Clone, Debug, Default, JsObject)]
pub struct PromptInfo {
    /// The question, as the server words it.
    pub text: String,
    /// Whether the answer may show as it is typed (a one-time code may; a password not).
    pub echo: bool,
}

/// TSX's answer to the last question asked: `accept` for a host key, `secret`
/// for a passphrase or password, `answers` for prompts; nothing set (or
/// `cancel`) gives up connecting.
#[derive(Clone, Debug, Default, JsObject)]
pub struct SshReply {
    /// Trust the host key.
    #[prop(default)]
    pub accept: bool,
    /// The passphrase or password.
    pub secret: Option<String>,
    /// The answers to the prompts, in order.
    pub answers: Option<Vec<String>>,
    /// Keep the unlocked private key in the SSH agent for the rest of the run.
    #[prop(default)]
    pub remember: bool,
    /// The user gave up.
    #[prop(default)]
    pub cancel: bool,
}

/// Sends events to TSX from the connection's task.
#[derive(Clone)]
pub struct Emitter {
    sender: mpsc::UnboundedSender<SshEvent>,
}

impl Emitter {
    pub fn new(sender: mpsc::UnboundedSender<SshEvent>) -> Self {
        Self { sender }
    }

    pub fn emit(&self, event: SshEvent) {
        // TSX dropping the session ends the receiver; nothing listens then.
        let _ = self.sender.send(event);
    }

    pub fn log(&self, hop: &str, level: &str, text: impl Into<String>) {
        self.emit(SshEvent {
            kind: "log".into(),
            hop: Some(hop.into()),
            level: Some(level.into()),
            text: Some(text.into()),
            ..Default::default()
        });
    }

    pub fn data(&self, text: String) {
        if !text.is_empty() {
            self.emit(SshEvent { kind: "data".into(), text: Some(text), ..Default::default() });
        }
    }
}

/// Asks TSX something and waits for the answer. Only one question is open
/// at a time: the connection asks them in order.
#[derive(Clone)]
pub struct Prompter {
    pub emitter: Emitter,
    replies: Arc<Mutex<mpsc::UnboundedReceiver<SshReply>>>,
}

impl Prompter {
    pub fn new(emitter: Emitter, replies: mpsc::UnboundedReceiver<SshReply>) -> Self {
        Self { emitter, replies: Arc::new(Mutex::new(replies)) }
    }

    /// Sends `event` and waits for its answer; `None` when the user gave up
    /// or the session went away.
    pub async fn ask(&self, event: SshEvent) -> Option<SshReply> {
        let mut replies = self.replies.lock().await;
        // An answer left from an earlier question is stale.
        while replies.try_recv().is_ok() {}
        self.emitter.emit(event);
        let reply = replies.recv().await?;
        (!reply.cancel).then_some(reply)
    }
}
