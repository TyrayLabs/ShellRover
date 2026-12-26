//! The entries of the app's own known_hosts, for the page that lists and removes them.

use std::fs;

use nsh_core::prelude::*;
use russh::keys::PublicKey;

use crate::ssh::hostkey;

/// One server key known_hosts vouches for.
#[derive(Clone, Debug, Default, JsObject)]
pub struct KnownHost {
    /// Its line in the file, from 1 (comments and blank lines counted).
    pub line: u32,
    /// The names it is for (`example.com`, `[10.0.0.2]:2222`); empty when hashed.
    pub hosts: Vec<String>,
    /// Whether the names are hashed (`HashKnownHosts`), so they cannot be shown.
    pub hashed: bool,
    /// `ED25519`, `RSA`, `ECDSA`.
    pub algorithm: String,
    /// `SHA256:…`.
    pub fingerprint: String,
}

/// The app's own known_hosts (see [`hostkey::known_hosts_path`]).
#[module]
pub struct KnownHosts;

#[module]
impl KnownHosts {
    /// The file's path.
    pub fn path() -> String {
        hostkey::known_hosts_path().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default()
    }

    /// Every key in the file, in its order; lines that are not keys are skipped.
    pub async fn list() -> Result<Vec<KnownHost>, String> {
        blocking(|| {
            let Some(path) = hostkey::known_hosts_path() else { return Ok(Vec::new()) };
            let text = match fs::read_to_string(&path) {
                Ok(text) => text,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
                Err(e) => return Err(e.to_string()),
            };
            Ok(parse(&text))
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Removes the key on line `line`; the server's key is asked for again next time.
    pub async fn remove(line: u32) -> Result<(), String> {
        blocking(move || {
            let path = hostkey::known_hosts_path().ok_or("找不到配置目录")?;
            let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let kept: Vec<&str> = text.lines().enumerate().filter(|(i, _)| *i as u32 + 1 != line).map(|(_, l)| l).collect();
            let mut out = kept.join("\n");
            out.push('\n');
            crate::config::write_atomic(&path, out.as_bytes()).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

fn parse(text: &str) -> Vec<KnownHost> {
    text.lines()
        .enumerate()
        .filter_map(|(i, line)| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let mut fields = line.split_whitespace();
            let mut hosts = fields.next()?;
            // A marker (`@cert-authority`, `@revoked`) comes before the names.
            if hosts.starts_with('@') {
                hosts = fields.next()?;
            }
            let (kind, base64) = (fields.next()?, fields.next()?);
            let key = PublicKey::from_openssh(&format!("{kind} {base64}")).ok()?;
            let hashed = hosts.starts_with("|1|");
            Some(KnownHost {
                line: i as u32 + 1,
                hosts: if hashed { Vec::new() } else { hosts.split(',').map(str::to_owned).collect() },
                hashed,
                algorithm: hostkey::algorithm_label(&key),
                fingerprint: hostkey::fingerprint(&key),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_names_keys_and_line_numbers() {
        let text = "# comment\n\nexample.com,10.0.0.1 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n|1|abc=|def= ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\nnot a key\n";
        let entries = parse(text);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].line, 3);
        assert_eq!(entries[0].hosts, vec!["example.com", "10.0.0.1"]);
        assert_eq!(entries[0].algorithm, "ED25519");
        assert!(entries[1].hashed);
        assert_eq!(entries[1].line, 4);
    }
}
