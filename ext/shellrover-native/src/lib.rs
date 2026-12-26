//! ShellRover's Rust, exported to the TSX UI as `shellrover-native`
//! (declarations generated into `.nsh/types/shellrover-native.d.ts`).
//!
//! Each area is a module of its own, registered in [`native`]:
//! - [`about`]: the build and the system, for the about page;
//! - [`config`]: the configuration files in `%APPDATA%\ShellRover`;
//! - [`credentials`]: saved passwords, in the Windows Credential Manager;
//! - [`dialogs`]: the system's file dialogs and file manager;
//! - [`keys`]: the user's SSH keys and agent;
//! - [`known_hosts`]: the servers the app's own known_hosts vouches for;
//! - [`ssh`]: SSH sessions.

use nsh_core::prelude::*;

pub mod about;
pub mod config;
pub mod credentials;
pub mod dialogs;
pub mod keys;
pub mod known_hosts;
pub mod runtime;
pub mod ssh;

/// What the nshm exports to TSX, imported from `shellrover-native`.
#[native_module("shellrover-native")]
fn native(registry: &mut Registry) {
    registry.module::<about::AppInfo>();
    registry.module::<config::Config>();
    registry.module::<credentials::Credentials>();
    registry.module::<dialogs::Dialogs>();
    registry.module::<keys::Keys>();
    registry.module::<known_hosts::KnownHosts>();
    registry.class::<ssh::SshSession>();
}
