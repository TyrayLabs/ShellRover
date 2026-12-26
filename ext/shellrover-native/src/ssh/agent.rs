//! Reaching the user's SSH agent: Windows' OpenSSH Authentication Agent
//! (its named pipe), `SSH_AUTH_SOCK` elsewhere.

use russh::keys::agent::client::AgentClient;

/// The pipe Windows' OpenSSH Authentication Agent listens on.
#[cfg(windows)]
const OPENSSH_AGENT_PIPE: &str = r"\\.\pipe\openssh-ssh-agent";

#[cfg(windows)]
pub type Agent = AgentClient<tokio::net::windows::named_pipe::NamedPipeClient>;
#[cfg(not(windows))]
pub type Agent = AgentClient<tokio::net::UnixStream>;

pub async fn connect() -> Result<Agent, String> {
    #[cfg(windows)]
    let agent = AgentClient::connect_named_pipe(OPENSSH_AGENT_PIPE).await;
    #[cfg(not(windows))]
    let agent = AgentClient::connect_env().await;
    agent.map_err(|_| "连不上 SSH Agent：请确认 OpenSSH Authentication Agent 服务已启动".to_owned())
}
