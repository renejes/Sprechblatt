use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=swift-speech-helper/main.swift");
    println!("cargo:rerun-if-changed=Info.plist");

    #[cfg(target_os = "macos")]
    {
        let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
        let swift_src = manifest_dir.join("swift-speech-helper/main.swift");
        let out_dir = manifest_dir.join("bin");
        let _ = std::fs::create_dir_all(&out_dir);
        let out_bin = out_dir.join("sprechblatt-speech-helper");

        let needs_build = match (
            std::fs::metadata(&swift_src).and_then(|m| m.modified()),
            std::fs::metadata(&out_bin).and_then(|m| m.modified()),
        ) {
            (Ok(src_time), Ok(bin_time)) => src_time > bin_time,
            (Ok(_), Err(_)) => true,
            _ => false,
        };

        if needs_build {
            let status = Command::new("swiftc")
                .args([
                    "-O",
                    "-parse-as-library",
                    swift_src.to_str().unwrap(),
                    "-o",
                    out_bin.to_str().unwrap(),
                ])
                .status();

            if let Ok(s) = status {
                if !s.success() {
                    println!("cargo:warning=swiftc failed to build sprechblatt-speech-helper");
                }
            }
        }
    }

    tauri_build::build()
}
