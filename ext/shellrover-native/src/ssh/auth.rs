//! Signing in to one server: with a private key, a password or the SSH
//! agent, then any further step the server asks for (a one-time code),
//! asking the user through TSX when a secret is missing.

use std::path::Path;
use std::sync::Arc;

use russh::MethodKind;
use russh::client::{AuthResult, Handle, Handler, KeyboardInteractiveAuthResponse};
use russh::keys::{Error as KeyError, PrivateKey, PrivateKeyWithHashAlg, load_secret_key};

use super::events::{PromptInfo, Prompter, SshEvent};

/// How many times a passphrase or password may be typed wrong before giving up.
pub const MAX_SECRET_TRIES: u32 = 3;

/// Who signs in to a server, and how.
#[derive(Clone, Debug, Default, nsh_core::prelude::JsObject)]
pub struct SshTarget {
    /// The server's name or address.
    pub host: String,
    /// Its port (22 by default).
    #[prop(default = 22)]
    pub port: u32,
    /// The user to sign in as.
    pub user: String,
    /// `key`, `password` or `agent`.
    pub auth: String,
    /// The private key's file, for `key`.
    pub key_path: Option<String>,
    /// A saved password, tried before asking.
    pub password: Option<String>,
    /// A saved passphrase of the private key, tried before asking.
    pub passphrase: Option<String>,
}

impl SshTarget {
    pub fn port(&self) -> u16 {
        u16::try_from(self.port).unwrap_or(22)
    }
}

/// Why signing in did not succeed.
pub enum AuthFailure {
    /// The user gave up when asked for a secret.
    Cancelled,
    /// The server refused every way tried: what was tried, what it accepts.
    Refused { tried: Vec<String>, methods: Vec<String>, message: String },
    /// Something broke on the way (the connection, a key file).
    Error(String),
}

impl From<russh::Error> for AuthFailure {
    fn from(e: russh::Error) -> Self {
        AuthFailure::Error(e.to_string())
    }
}

enum Step {
    Done,
    /// Accepted, but the server wants another method too.
    Partial(Vec<MethodKind>),
    Refused(Vec<MethodKind>),
}

impl From<AuthResult> for Step {
    fn from(result: AuthResult) -> Self {
        match result {
            AuthResult::Success => Step::Done,
            AuthResult::Failure { remaining_methods, partial_success: true } => Step::Partial(remaining_methods.to_vec()),
            AuthResult::Failure { remaining_methods, .. } => Step::Refused(remaining_methods.to_vec()),
        }
    }
}

/// Signs in to the server `handle` is connected to as `target` says.
pub async fn authenticate<H: Handler>(handle: &mut Handle<H>, target: &SshTarget, prompter: &Prompter, hop: &str) -> Result<(), AuthFailure>
where
    AuthFailure: From<H::Error>,
{
    let mut tried = Vec::new();
    let user = target.user.clone();

    // Ask with no credentials first, as OpenSSH does: the server answers with the ways it accepts.
    let mut methods = match Step::from(handle.authenticate_none(&user).await?) {
        Step::Done => return Ok(()),
        Step::Partial(m) | Step::Refused(m) => m,
    };

    let mut step = match target.auth.as_str() {
        "key" => by_key(handle, target, prompter, hop, &mut tried).await?,
        "agent" => by_agent(handle, &user, prompter, hop, &mut tried).await?,
        _ => by_password(handle, target, prompter, hop, &methods, &mut tried).await?,
    };

    // A server may accept a key and then ask for a one-time code (or a password).
    while let Step::Partial(remaining) = step {
        methods = remaining.clone();
        prompter.emitter.log(hop, "ok", "第一步验证通过，服务器要求继续验证");
        step = if remaining.contains(&MethodKind::KeyboardInteractive) {
            by_keyboard_interactive(handle, &user, None, prompter, hop, &mut tried).await?
        } else if remaining.contains(&MethodKind::Password) {
            by_password(handle, target, prompter, hop, &remaining, &mut tried).await?
        } else {
            Step::Refused(remaining)
        };
    }

    match step {
        Step::Done => Ok(()),
        Step::Refused(remaining) => {
            if !remaining.is_empty() {
                methods = remaining;
            }
            let methods: Vec<String> = methods.iter().map(String::from).collect();
            let message = format!("{}@{}: Permission denied ({}).", target.user, target.host, methods.join(","));
            Err(AuthFailure::Refused { tried, methods, message })
        }
        Step::Partial(_) => unreachable!("handled by the loop above"),
    }
}

/// The file name of a key, as the user knows it (`id_ed25519`).
fn key_name(path: &str) -> String {
    Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_owned())
}

async fn by_key<H: Handler>(
    handle: &mut Handle<H>,
    target: &SshTarget,
    prompter: &Prompter,
    hop: &str,
    tried: &mut Vec<String>,
) -> Result<Step, AuthFailure>
where
    AuthFailure: From<H::Error>,
{
    let path = target.key_path.clone().unwrap_or_default();
    let name = key_name(&path);
    let key = unlock_key(&path, target.passphrase.as_deref(), prompter, hop).await?;
    prompter.emitter.log(hop, "info", format!("使用私钥 {name} 登录"));
    tried.push(name);
    let hash = handle.best_supported_rsa_hash().await?.flatten();
    let result = handle.authenticate_publickey(&target.user, PrivateKeyWithHashAlg::new(Arc::new(key), hash)).await?;
    Ok(result.into())
}

/// Reads the private key at `path`, asking for its passphrase when it is
/// locked: `saved` first, then the user, at most [`MAX_SECRET_TRIES`] times.
async fn unlock_key(path: &str, saved: Option<&str>, prompter: &Prompter, hop: &str) -> Result<PrivateKey, AuthFailure> {
    match load_secret_key(path, None) {
        Ok(key) => return Ok(key),
        Err(KeyError::KeyIsEncrypted) => {}
        Err(e) => return Err(AuthFailure::Error(format!("读取私钥 {path} 失败：{e}"))),
    }
    if let Some(saved) = saved
        && let Ok(key) = load_secret_key(path, Some(saved))
    {
        return Ok(key);
    }
    prompter.emitter.log(hop, "info", format!("私钥 {} 需要密码", key_name(path)));
    for attempt in 1..=MAX_SECRET_TRIES {
        let event = SshEvent {
            kind: "passphrase".into(),
            hop: Some(hop.into()),
            key_path: Some(path.into()),
            attempt: Some(attempt),
            ..Default::default()
        };
        let Some(reply) = prompter.ask(event).await else {
            return Err(AuthFailure::Cancelled);
        };
        match load_secret_key(path, Some(&reply.secret.unwrap_or_default())) {
            Ok(key) => {
                if reply.remember {
                    keep_in_agent(&key, prompter, hop).await;
                }
                return Ok(key);
            }
            Err(_) => prompter.emitter.log(hop, "warn", format!("私钥密码不对（第 {attempt} 次）")),
        }
    }
    Err(AuthFailure::Error(format!("私钥密码连续输错 {MAX_SECRET_TRIES} 次，已停止尝试")))
}

/// Hands an unlocked key to the SSH agent, so later sessions need no passphrase.
async fn keep_in_agent(key: &PrivateKey, prompter: &Prompter, hop: &str) {
    let result = match super::agent::connect().await {
        Ok(mut agent) => agent.add_identity(key, &[]).await.map_err(|e| e.to_string()),
        Err(e) => Err(e),
    };
    match result {
        Ok(()) => prompter.emitter.log(hop, "ok", "私钥已交给 SSH Agent 保管，本次运行期间不用再输密码"),
        Err(e) => prompter.emitter.log(hop, "warn", format!("没能交给 SSH Agent 保管：{e}")),
    }
}

async fn by_password<H: Handler>(
    handle: &mut Handle<H>,
    target: &SshTarget,
    prompter: &Prompter,
    hop: &str,
    methods: &[MethodKind],
    tried: &mut Vec<String>,
) -> Result<Step, AuthFailure>
where
    AuthFailure: From<H::Error>,
{
    // Many servers take passwords through keyboard-interactive only.
    if !methods.contains(&MethodKind::Password) && methods.contains(&MethodKind::KeyboardInteractive) {
        return by_keyboard_interactive(handle, &target.user, target.password.clone(), prompter, hop, tried).await;
    }
    tried.push("密码".into());
    let mut saved = target.password.clone();
    let mut last = Step::Refused(methods.to_vec());
    for attempt in 1..=MAX_SECRET_TRIES {
        let password = match saved.take() {
            Some(password) => password,
            None => ask_secret(prompter, hop, "password", attempt).await?,
        };
        last = handle.authenticate_password(&target.user, password).await?.into();
        if !matches!(last, Step::Refused(_)) {
            return Ok(last);
        }
        prompter.emitter.log(hop, "warn", format!("密码不对（第 {attempt} 次）"));
    }
    Ok(last)
}

async fn ask_secret(prompter: &Prompter, hop: &str, kind: &str, attempt: u32) -> Result<String, AuthFailure> {
    let event = SshEvent { kind: kind.into(), hop: Some(hop.into()), attempt: Some(attempt), ..Default::default() };
    prompter.ask(event).await.and_then(|r| r.secret).ok_or(AuthFailure::Cancelled)
}

async fn by_agent<H: Handler>(
    handle: &mut Handle<H>,
    user: &str,
    prompter: &Prompter,
    hop: &str,
    tried: &mut Vec<String>,
) -> Result<Step, AuthFailure>
where
    AuthFailure: From<H::Error>,
{
    let mut agent = super::agent::connect().await.map_err(AuthFailure::Error)?;
    let identities = agent.request_identities().await.map_err(|e| AuthFailure::Error(format!("读取 SSH Agent 的密钥失败：{e}")))?;
    if identities.is_empty() {
        return Err(AuthFailure::Error("SSH Agent 里没有密钥，先用 ssh-add 添加".into()));
    }
    let hash = handle.best_supported_rsa_hash().await?.flatten();
    let mut last = Step::Refused(Vec::new());
    for key in identities {
        let comment = key.comment().to_string();
        let label = if comment.is_empty() { super::hostkey::fingerprint(&key) } else { comment };
        prompter.emitter.log(hop, "info", format!("尝试 SSH Agent 中的密钥 {label}"));
        tried.push(format!("Agent：{label}"));
        let result = handle
            .authenticate_publickey_with(user, key, hash, &mut agent)
            .await
            .map_err(|e| AuthFailure::Error(e.to_string()))?;
        last = result.into();
        if !matches!(last, Step::Refused(_)) {
            return Ok(last);
        }
    }
    Ok(last)
}

/// Answers the server's questions: a single hidden one with `password` when
/// given (a password through keyboard-interactive), the rest by the user.
async fn by_keyboard_interactive<H: Handler>(
    handle: &mut Handle<H>,
    user: &str,
    mut password: Option<String>,
    prompter: &Prompter,
    hop: &str,
    tried: &mut Vec<String>,
) -> Result<Step, AuthFailure>
where
    AuthFailure: From<H::Error>,
{
    tried.push("键盘交互验证".into());
    let mut response = handle.authenticate_keyboard_interactive_start(user, None).await?;
    loop {
        match response {
            KeyboardInteractiveAuthResponse::Success => return Ok(Step::Done),
            KeyboardInteractiveAuthResponse::Failure { remaining_methods, partial_success } => {
                let remaining = remaining_methods.to_vec();
                return Ok(if partial_success { Step::Partial(remaining) } else { Step::Refused(remaining) });
            }
            KeyboardInteractiveAuthResponse::InfoRequest { name, instructions, prompts } => {
                let answers = if prompts.is_empty() {
                    Vec::new()
                } else if let (1, false, Some(p)) = (prompts.len(), prompts[0].echo, password.take()) {
                    vec![p]
                } else {
                    let event = SshEvent {
                        kind: "prompts".into(),
                        hop: Some(hop.into()),
                        name: Some(name),
                        text: Some(instructions),
                        prompts: Some(prompts.into_iter().map(|p| PromptInfo { text: p.prompt, echo: p.echo }).collect()),
                        ..Default::default()
                    };
                    prompter.ask(event).await.and_then(|r| r.answers).ok_or(AuthFailure::Cancelled)?
                };
                response = handle.authenticate_keyboard_interactive_respond(answers).await?;
            }
        }
    }
}
