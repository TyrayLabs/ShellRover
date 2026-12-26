//! Saved passwords, kept by the system: the Windows Credential Manager
//! (the macOS Keychain, the Secret Service on Linux). Each secret is a
//! generic credential of the service `ShellRover` under an account name the
//! app chooses (`host:<id>`, `key:<path>`); nothing is written to the
//! app's own files.

use keyring::{Entry, Error};
use nsh_core::prelude::*;

/// The service every ShellRover credential is filed under.
const SERVICE: &str = "ShellRover";

/// Passwords kept in the system's credential store.
#[module]
pub struct Credentials;

#[module]
impl Credentials {
    /// Saves `secret` under `account`, replacing what was there.
    pub async fn save(account: String, secret: String) -> Result<(), String> {
        run(move || entry(&account)?.set_password(&secret).map_err(describe)).await
    }

    /// The secret saved under `account`; `null` when there is none.
    pub async fn get(account: String) -> Result<Option<String>, String> {
        run(move || match entry(&account)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(describe(e)),
        })
        .await
    }

    /// Forgets the secret saved under `account`; nothing happens when there is none.
    pub async fn remove(account: String) -> Result<(), String> {
        run(move || match entry(&account)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(describe(e)),
        })
        .await
    }
}

fn entry(account: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, account).map_err(describe)
}

fn describe(error: Error) -> String {
    format!("系统凭据管理器出错：{error}")
}

/// The credential store blocks (it may ask the system), so it runs off the engine thread.
async fn run<R: Send + 'static>(f: impl FnOnce() -> Result<R, String> + Send + 'static) -> Result<R, String> {
    blocking(f).await.map_err(|e| e.to_string())?
}
