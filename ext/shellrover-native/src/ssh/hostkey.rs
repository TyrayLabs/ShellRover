//! Checking a server's key against the app's own known_hosts file (in the
//! OpenSSH format, kept beside the app's config, not `~/.ssh/known_hosts`),
//! and asking the user when it is new or has changed.

use std::fs;
use std::path::PathBuf;

use russh::keys::known_hosts::{known_host_keys_path, learn_known_hosts_path};
use russh::keys::{Error as KeyError, HashAlg, PublicKey, check_known_hosts_path};

use super::events::{HostKeyInfo, Prompter, SshEvent};

/// What to do with keys known_hosts does not vouch for.
#[derive(Clone, Copy, Debug)]
pub struct HostKeyPolicy {
    /// Trust a server seen for the first time without asking.
    pub accept_unknown: bool,
    /// Stop and ask when a server's key changed (else go on, with a warning).
    pub block_changed: bool,
}

/// Names another known_hosts file than the user's: the tests' own, so they never touch the real one.
pub const KNOWN_HOSTS_ENV: &str = "SHELLROVER_KNOWN_HOSTS";

/// The app's own `known_hosts` in its config folder (or the file
/// [`KNOWN_HOSTS_ENV`] names). Only servers trusted in this app are in it.
pub fn known_hosts_path() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os(KNOWN_HOSTS_ENV) {
        return Some(PathBuf::from(path));
    }
    crate::config::config_dir().ok().map(|dir| dir.join("known_hosts"))
}

/// The algorithm of `key` as people say it: `ED25519`, `RSA`, `ECDSA`.
pub fn algorithm_label(key: &PublicKey) -> String {
    let name = key.algorithm().as_str().to_owned();
    let name = name.trim_start_matches("ssh-").trim_start_matches("sk-");
    if name.starts_with("ecdsa") {
        "ECDSA".into()
    } else if name.starts_with("rsa") {
        "RSA".into()
    } else {
        name.split('@').next().unwrap_or(name).to_uppercase()
    }
}

pub fn fingerprint(key: &PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// The randomart picture `ssh-keygen -lv` draws for `key`.
pub fn randomart(key: &PublicKey) -> String {
    let bits = match key.key_data().rsa() {
        // The modulus' bytes, less the zero byte that keeps it positive.
        Some(rsa) => rsa.n.as_bytes().iter().skip_while(|b| **b == 0).count() * 8,
        None => 256,
    };
    key.fingerprint(HashAlg::Sha256)
        .to_randomart(&format!("[{} {bits}]", algorithm_label(key)))
}

/// Whether to go on with the server at `host:port` that showed `key`: yes
/// when known_hosts has it; otherwise as the policy and the user decide,
/// recording the key when it is trusted. `hop` names the server in events.
pub async fn verify(host: &str, port: u16, key: &PublicKey, policy: HostKeyPolicy, prompter: &Prompter, hop: &str) -> bool {
    let emitter = &prompter.emitter;
    let Some(path) = known_hosts_path() else {
        emitter.log(hop, "warn", "找不到配置目录，无法校验主机指纹");
        return false;
    };
    let address = format!("{host}:{port}");
    let mut info = HostKeyInfo {
        status: "unknown".into(),
        address,
        algorithm: algorithm_label(key),
        fingerprint: fingerprint(key),
        randomart: randomart(key),
        ..Default::default()
    };

    // The key known_hosts had, when it changed: replaced once the new one is trusted.
    let mut replaced: Option<PublicKey> = None;
    match check_known_hosts_path(host, port, key, &path) {
        Ok(true) => {
            emitter.log(hop, "ok", "主机指纹与 known_hosts 一致");
            return true;
        }
        Ok(false) => {
            if policy.accept_unknown {
                emitter.log(hop, "warn", format!("{host} 不在 known_hosts 中，已按设置自动接受并记住"));
                return remember(host, port, key, None, prompter, hop);
            }
            emitter.log(hop, "warn", format!("{host} 不在 known_hosts 中，等待你确认指纹"));
        }
        Err(KeyError::KeyChanged { line }) => {
            info.status = "changed".into();
            info.saved_line = Some(line as u32);
            replaced = saved_key(host, port, line, &path);
            if let Some(saved) = &replaced {
                info.saved_fingerprint = Some(fingerprint(saved));
                info.saved_algorithm = Some(algorithm_label(saved));
            }
            if !policy.block_changed {
                emitter.log(hop, "warn", "主机指纹与 known_hosts 中保存的不一致，已按设置继续连接");
                return remember(host, port, key, replaced.as_ref(), prompter, hop);
            }
            emitter.log(hop, "warn", "主机指纹与 known_hosts 中保存的不一致，已暂停连接");
        }
        Err(e) => {
            emitter.log(hop, "error", format!("读取 known_hosts 失败：{e}"));
            return false;
        }
    }

    let event = SshEvent { kind: "hostKey".into(), hop: Some(hop.into()), host_key: Some(info), ..Default::default() };
    match prompter.ask(event).await {
        Some(reply) if reply.accept => remember(host, port, key, replaced.as_ref(), prompter, hop),
        _ => {
            emitter.log(hop, "error", "你没有信任这台主机的指纹，已取消连接");
            false
        }
    }
}

fn saved_key(host: &str, port: u16, line: usize, path: &PathBuf) -> Option<PublicKey> {
    known_host_keys_path(host, port, path).ok()?.into_iter().find(|(l, _)| *l == line).map(|(_, key)| key)
}

/// Records `key` for the server, dropping the lines of its old key
/// `replacing` first. Goes on either way; a failure to write is logged.
fn remember(host: &str, port: u16, key: &PublicKey, replacing: Option<&PublicKey>, prompter: &Prompter, hop: &str) -> bool {
    let Some(path) = known_hosts_path() else { return true };
    let result = replacing
        .map(|old| forget_key(&path, &host_pattern(host, port), old))
        .unwrap_or(Ok(()))
        .and_then(|()| learn_known_hosts_path(host, port, key, &path).map_err(|e| e.to_string()));
    match result {
        Ok(()) => prompter.emitter.log(hop, "ok", "已把主机指纹保存到 known_hosts"),
        Err(e) => prompter.emitter.log(hop, "warn", format!("没能写入 known_hosts：{e}")),
    }
    true
}

/// How known_hosts names the server: `host`, or `[host]:port` off port 22.
fn host_pattern(host: &str, port: u16) -> String {
    if port == 22 { host.to_owned() } else { format!("[{host}]:{port}") }
}

/// Removes the known_hosts lines that hold `key` for `pattern` (or for a
/// hashed name, which cannot be read back), keeping every other line as it is.
fn forget_key(path: &PathBuf, pattern: &str, key: &PublicKey) -> Result<(), String> {
    let encoded = key.to_openssh().map_err(|e| e.to_string())?;
    let key_base64 = encoded.split_whitespace().nth(1).unwrap_or_default().to_owned();
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let kept: Vec<&str> = text
        .lines()
        .filter(|line| {
            let mut fields = line.split_whitespace();
            let (Some(hosts), Some(_), Some(base64)) = (fields.next(), fields.next(), fields.next()) else {
                return true;
            };
            let names_server = hosts.starts_with("|1|") || hosts.split(',').any(|h| h == pattern);
            !(names_server && base64 == key_base64)
        })
        .collect();
    let mut out = kept.join("\n");
    out.push('\n');
    crate::config::write_atomic(path, out.as_bytes()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const OLD: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";
    const OTHER: &str = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBuKCRpu/+8yNvpdAD3vkCcI5gAbl0cfRpWvcWHFvi7r";

    #[test]
    fn forgets_only_the_old_key_of_that_server() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("known_hosts");
        fs::write(&path, format!("# mine\nexample.com {OLD}\nother.com {OLD}\nexample.com {OTHER}\n")).unwrap();
        let old = PublicKey::from_openssh(OLD).unwrap();
        forget_key(&path, "example.com", &old).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), format!("# mine\nother.com {OLD}\nexample.com {OTHER}\n"));
    }

    #[test]
    fn names_servers_off_port_22_in_brackets() {
        assert_eq!(host_pattern("a.com", 22), "a.com");
        assert_eq!(host_pattern("a.com", 2222), "[a.com]:2222");
    }
}
