//! What the about page says about the build: when, from which commit, and
//! the SSH library's version, as `SHELLROVER_*` variables for `about.rs`.

use std::path::Path;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

/// Git's output in the crate's checkout; `None` without Git or a checkout.
fn git(args: &[&str]) -> Option<String> {
    let out = Command::new("git").args(args).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

/// The version `Cargo.toml` pins russh to (`"=0.55.0"`). nsh builds the crate
/// from a manifest it generates, which quotes the names (`"russh" = …`).
fn russh_version() -> String {
    let manifest = std::fs::read_to_string("Cargo.toml").expect("Cargo.toml");
    let line = manifest
        .lines()
        .find(|l| l.starts_with("russh = ") || l.starts_with("\"russh\" = "))
        .expect("russh in Cargo.toml");
    let from = line.find("\"=").expect("russh pinned to one version (\"=x.y.z\")") + 2;
    line[from..].split('"').next().unwrap().to_owned()
}

fn main() {
    let built = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let commit = git(&["rev-parse", "--short=7", "HEAD"]).unwrap_or_default();
    let modified = git(&["status", "--porcelain", "--untracked-files=no"]).is_some_and(|s| !s.is_empty());
    println!("cargo:rustc-env=SHELLROVER_BUILT_AT={built}");
    println!("cargo:rustc-env=SHELLROVER_COMMIT={commit}");
    println!("cargo:rustc-env=SHELLROVER_MODIFIED={modified}");
    println!("cargo:rustc-env=SHELLROVER_RUSSH={}", russh_version());

    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=Cargo.toml");
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        // A packaged app says when it was built: a file that never exists runs this every time.
        println!("cargo:rerun-if-changed=.always");
    } else if let Some(log) = git(&["rev-parse", "--path-format=absolute", "--git-path", "logs/HEAD"])
        && Path::new(&log).exists()
    {
        // While developing, only a new commit does, so the crate is not built again each time.
        println!("cargo:rerun-if-changed={log}");
    }
}
