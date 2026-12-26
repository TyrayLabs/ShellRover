//! Reading SSH keys: what a private key file is (type, fingerprint, its
//! public key, whether it is locked), and whether the SSH agent runs. Which
//! keys the app has is TSX's to know; nothing here looks through `~/.ssh`.

use std::fs;
use std::path::Path;

use nsh_core::prelude::*;
use russh::keys::ssh_key::{PrivateKey, PublicKey};

use crate::ssh::{agent, hostkey};

/// A key file, as the new-host dialog and the sign-in errors describe it.
#[derive(Clone, Debug, Default, JsObject)]
pub struct KeyInfo {
    /// Its path.
    pub path: String,
    /// Its file name (`id_ed25519`).
    pub name: String,
    /// `ED25519`, `RSA`, `ECDSA`.
    pub algorithm: String,
    /// `SHA256:…`.
    pub fingerprint: String,
    /// Whether it needs a passphrase.
    pub encrypted: bool,
    /// Its comment (often `user@host`).
    pub comment: String,
    /// The public key, as a line of `authorized_keys` (`ssh-ed25519 AAAA… comment`).
    pub public_key: String,
}

/// Whether the SSH agent runs, and how many keys it holds.
#[derive(Clone, Debug, Default, JsObject)]
pub struct AgentStatus {
    pub running: bool,
    pub keys: u32,
}

/// The user's SSH keys.
#[module]
pub struct Keys;

#[module]
impl Keys {
    /// What the private key at `path` is; an error when it is no key.
    pub async fn inspect(path: String) -> Result<KeyInfo, String> {
        blocking(move || inspect(Path::new(&path))).await.map_err(|e| e.to_string())?
    }

    /// `~/.ssh`, where keys are usually kept.
    pub fn ssh_dir() -> String {
        dirs::home_dir().map(|h| h.join(".ssh").to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// Whether the agent runs and how many keys it has.
    pub async fn agent_status() -> AgentStatus {
        // The agent's pipe is Tokio I/O: it runs on the SSH runtime.
        let status = crate::runtime::spawn(async {
            match agent::connect().await {
                Ok(mut client) => {
                    let keys = client.request_identities().await.map(|ids| ids.len() as u32).unwrap_or(0);
                    AgentStatus { running: true, keys }
                }
                Err(_) => AgentStatus { running: false, keys: 0 },
            }
        });
        status.await.unwrap_or_default()
    }
}

fn inspect(path: &Path) -> Result<KeyInfo, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("读不到 {}：{e}", path.display()))?;
    let key = PrivateKey::from_openssh(&text).map_err(|_| format!("{} 不是 OpenSSH 格式的私钥", path.display()))?;
    let public = PublicKey::from(key.public_key().clone());
    Ok(KeyInfo {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        algorithm: hostkey::algorithm_label(&public),
        fingerprint: hostkey::fingerprint(&public),
        encrypted: key.is_encrypted(),
        comment: key.comment().to_string(),
        public_key: public_line(path, &key)?,
    })
}

/// `key`'s public key as an `authorized_keys` line. An encrypted key keeps
/// its public half in the clear but not its comment, so the `.pub` beside
/// it, when it holds the same key, gives the line with the comment.
fn public_line(path: &Path, key: &PrivateKey) -> Result<String, String> {
    let derived = key.public_key();
    let mut pub_path = path.as_os_str().to_owned();
    pub_path.push(".pub");
    if let Some(beside) = fs::read_to_string(&pub_path).ok().and_then(|t| PublicKey::from_openssh(t.trim()).ok()) {
        if beside.key_data() == derived.key_data() {
            return beside.to_openssh().map_err(|e| e.to_string());
        }
    }
    derived.to_openssh().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use russh::keys::ssh_key::LineEnding;
    use russh::keys::ssh_key::rand_core::OsRng;
    use russh::keys::{Algorithm, PrivateKey};

    fn write_key(dir: &std::path::Path, locked: bool) -> (std::path::PathBuf, PrivateKey) {
        let path = dir.join("id_test");
        let mut key = PrivateKey::random(&mut OsRng, Algorithm::Ed25519).unwrap();
        key.set_comment("me@desk");
        let saved = if locked { key.encrypt(&mut OsRng, "secret").unwrap() } else { key.clone() };
        std::fs::write(&path, saved.to_openssh(LineEnding::LF).unwrap().as_bytes()).unwrap();
        (path, key)
    }

    #[test]
    fn gives_the_public_key_line_with_its_comment() {
        let dir = tempfile::tempdir().unwrap();
        let (path, key) = write_key(dir.path(), false);
        let info = super::inspect(&path).unwrap();
        assert!(!info.encrypted);
        assert_eq!(info.public_key, key.public_key().to_openssh().unwrap());
        assert!(info.public_key.ends_with(" me@desk"));
    }

    #[test]
    fn reads_a_locked_key_s_public_key_without_its_passphrase() {
        let dir = tempfile::tempdir().unwrap();
        let (path, key) = write_key(dir.path(), true);
        let info = super::inspect(&path).unwrap();
        assert!(info.encrypted);
        // Without the .pub there is no comment, but the key is right.
        let bare = russh::keys::PublicKey::from_openssh(&info.public_key).unwrap();
        assert_eq!(bare.key_data(), key.public_key().key_data());

        // With the .pub beside it, the line has the comment too.
        std::fs::write(dir.path().join("id_test.pub"), key.public_key().to_openssh().unwrap()).unwrap();
        assert_eq!(super::inspect(&path).unwrap().public_key, key.public_key().to_openssh().unwrap());
    }

    #[test]
    fn ignores_a_pub_file_of_another_key() {
        let dir = tempfile::tempdir().unwrap();
        let (path, key) = write_key(dir.path(), false);
        let other = PrivateKey::random(&mut OsRng, Algorithm::Ed25519).unwrap();
        std::fs::write(dir.path().join("id_test.pub"), other.public_key().to_openssh().unwrap()).unwrap();
        assert_eq!(super::inspect(&path).unwrap().public_key, key.public_key().to_openssh().unwrap());
    }
}
