//! Facts about this build and the system it runs on, for the about page.

use nsh_core::prelude::*;

/// Facts about the native side of the app.
#[module]
pub struct AppInfo;

#[module]
impl AppInfo {
    /// When the app was built, in seconds since 1970.
    pub fn built_at() -> f64 {
        env!("SHELLROVER_BUILT_AT").parse().unwrap_or(0.0)
    }

    /// The commit it was built from, shortened; empty when unknown.
    pub fn commit() -> String {
        env!("SHELLROVER_COMMIT").to_owned()
    }

    /// Whether changes that are not in that commit went into the build.
    pub fn modified() -> bool {
        env!("SHELLROVER_MODIFIED") == "true"
    }

    /// The version of russh, the SSH library.
    pub fn russh_version() -> String {
        env!("SHELLROVER_RUSSH").to_owned()
    }

    /// The system with its version and processor (`Windows 10 (19045) x64`).
    pub fn system() -> String {
        let arch = match std::env::consts::ARCH {
            "x86_64" => "x64",
            "aarch64" => "arm64",
            other => other,
        };
        format!("{} {arch}", os_name())
    }
}

#[cfg(windows)]
fn os_name() -> String {
    /// `OSVERSIONINFOW`.
    #[repr(C)]
    struct VersionInfo {
        size: u32,
        major: u32,
        minor: u32,
        build: u32,
        platform: u32,
        service_pack: [u16; 128],
    }
    #[link(name = "ntdll")]
    unsafe extern "system" {
        fn RtlGetVersion(info: *mut VersionInfo) -> i32;
    }
    let mut info =
        VersionInfo { size: size_of::<VersionInfo>() as u32, major: 0, minor: 0, build: 0, platform: 0, service_pack: [0; 128] };
    // SAFETY: `info` is a valid, writable structure of the size it says.
    if unsafe { RtlGetVersion(&mut info) } != 0 {
        return "Windows".into();
    }
    // Windows 11 still calls itself 10.0; its builds start at 22000.
    let name = if info.major == 10 && info.build >= 22000 { 11 } else { info.major };
    format!("Windows {name} ({})", info.build)
}

#[cfg(not(windows))]
fn os_name() -> String {
    match std::env::consts::OS {
        "macos" => "macOS".into(),
        "linux" => "Linux".into(),
        other => other.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_build() {
        assert!(AppInfo::built_at() > 1_700_000_000.0);
        assert!(AppInfo::russh_version().split('.').count() == 3, "{}", AppInfo::russh_version());
    }

    #[cfg(windows)]
    #[test]
    fn names_windows_with_its_build() {
        let system = AppInfo::system();
        assert!(system.starts_with("Windows 1") && system.contains('('), "{system}");
    }
}
