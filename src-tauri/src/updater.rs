use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::process::Command;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const GITHUB_LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/Kashkinnn/FSAssist/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_title: String,
    pub release_notes: String,
    pub published_at: String,
    pub asset_name: Option<String>,
    pub asset_url: Option<String>,
    pub asset_size: Option<u64>,
    pub checksum_url: Option<String>,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProgressPayload {
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GithubAsset {
    pub name: String,
    pub browser_download_url: String,
    pub size: u64,
}

#[derive(Debug, Clone, Deserialize)]
struct GithubReleaseResponse {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub html_url: Option<String>,
    #[serde(default)]
    pub assets: Vec<GithubAsset>,
}

pub fn parse_semver_tuple(tag: &str) -> Option<(u64, u64, u64)> {
    let stripped = tag.trim().trim_start_matches(['v', 'V']);
    let core = stripped
        .split(['-', '+'])
        .next()
        .unwrap_or("")
        .trim();
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    let Some(curr) = parse_semver_tuple(current) else {
        return false;
    };
    let Some(lat) = parse_semver_tuple(latest) else {
        return false;
    };
    lat > curr
}

pub fn select_best_installer_asset(
    assets: &[GithubAsset],
    target_os: &str,
) -> Option<GithubAsset> {
    let os = target_os.to_lowercase();
    if os == "windows" {
        if let Some(setup_exe) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with("-setup.exe"))
        {
            return Some(setup_exe.clone());
        }
        if let Some(any_exe) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".exe"))
        {
            return Some(any_exe.clone());
        }
        if let Some(msi) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".msi"))
        {
            return Some(msi.clone());
        }
    } else if os == "linux" {
        if let Some(appimage) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".appimage"))
        {
            return Some(appimage.clone());
        }
        if let Some(deb) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".deb"))
        {
            return Some(deb.clone());
        }
    } else if os == "macos" {
        if let Some(dmg) = assets
            .iter()
            .find(|a| a.name.to_lowercase().ends_with(".dmg"))
        {
            return Some(dmg.clone());
        }
    }
    assets
        .iter()
        .find(|a| !a.name.eq_ignore_ascii_case("checksums.txt"))
        .cloned()
}

pub fn verify_sha256_from_checksums(
    bytes: &[u8],
    asset_name: &str,
    checksums_txt: &str,
) -> Result<(), String> {
    let mut expected_hex: Option<String> = None;
    for line in checksums_txt.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut tokens = trimmed.split_whitespace();
        let Some(hash_tok) = tokens.next() else {
            continue;
        };
        let Some(file_tok) = tokens.next() else {
            continue;
        };
        let cleaned_file = file_tok.trim_start_matches('*');
        if cleaned_file.eq_ignore_ascii_case(asset_name) {
            expected_hex = Some(hash_tok.to_lowercase());
            break;
        }
    }

    let Some(expected) = expected_hex else {
        return Err(format!(
            "Asset '{asset_name}' not found in release checksums.txt"
        ));
    };

    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();

    if actual != expected {
        return Err(format!(
            "Installer SHA-256 verification failed (expected {expected}, got {actual})."
        ));
    }
    Ok(())
}

fn validate_allowed_github_url(url: &str) -> Result<(), String> {
    let lower = url.trim().to_lowercase();
    if lower.starts_with("https://github.com/kashkinnn/fsassist/")
        || lower.starts_with("https://objects.githubusercontent.com/")
        || lower.starts_with("https://api.github.com/repos/kashkinnn/fsassist/")
    {
        Ok(())
    } else {
        Err("Refusing to download update from untrusted non-GitHub URL.".to_string())
    }
}

pub async fn check_github_update() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(format!("FSAssist/{current_version}"))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let resp = client
        .get(GITHUB_LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub update server: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub update server returned HTTP {}",
            resp.status()
        ));
    }

    let release: GithubReleaseResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub release payload: {e}"))?;

    let latest_clean = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let update_available = is_newer_version(&current_version, &release.tag_name);
    let best_asset = select_best_installer_asset(&release.assets, std::env::consts::OS);
    let checksum_url = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("checksums.txt"))
        .map(|a| a.browser_download_url.clone());

    Ok(UpdateCheckResult {
        current_version,
        latest_version: latest_clean,
        update_available,
        release_title: release
            .name
            .unwrap_or_else(|| format!("FSAssist {}", release.tag_name)),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at.unwrap_or_default(),
        asset_name: best_asset.as_ref().map(|a| a.name.clone()),
        asset_url: best_asset.as_ref().map(|a| a.browser_download_url.clone()),
        asset_size: best_asset.as_ref().map(|a| a.size),
        checksum_url,
        html_url: release
            .html_url
            .unwrap_or_else(|| "https://github.com/Kashkinnn/FSAssist/releases".to_string()),
    })
}

pub async fn download_and_install_update(
    app: AppHandle,
    asset_url: String,
    asset_name: String,
    checksum_url: Option<String>,
) -> Result<String, String> {
    validate_allowed_github_url(&asset_url)?;
    if let Some(ref cs) = checksum_url {
        if !cs.trim().is_empty() {
            validate_allowed_github_url(cs)?;
        }
    }

    let safe_filename: String = asset_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe_filename.is_empty() {
        return Err("Invalid update installer filename.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent(format!("FSAssist/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))?;

    let mut resp = client
        .get(&asset_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update installer: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Update download failed with HTTP {}",
            resp.status()
        ));
    }

    let total_bytes = resp.content_length();
    let mut downloaded_bytes: u64 = 0;
    let mut buf: Vec<u8> = Vec::with_capacity(total_bytes.unwrap_or(8 * 1024 * 1024) as usize);

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Network interrupted while downloading update: {e}"))?
    {
        downloaded_bytes += chunk.len() as u64;
        buf.extend_from_slice(&chunk);
        let percent = total_bytes.and_then(|tot| {
            if tot > 0 {
                Some(((downloaded_bytes.saturating_mul(100)) / tot).min(100) as u8)
            } else {
                None
            }
        });
        let _ = app.emit(
            "fsassist://update-progress",
            UpdateProgressPayload {
                downloaded_bytes,
                total_bytes,
                percent,
            },
        );
    }

    if let Some(cs_url) = checksum_url {
        if !cs_url.trim().is_empty() {
            let cs_resp = client
                .get(&cs_url)
                .send()
                .await
                .map_err(|e| format!("Failed to fetch release checksums: {e}"))?;
            if cs_resp.status().is_success() {
                let cs_txt = cs_resp
                    .text()
                    .await
                    .map_err(|e| format!("Failed to read release checksums: {e}"))?;
                verify_sha256_from_checksums(&buf, &safe_filename, &cs_txt)?;
            }
        }
    }

    let dest_path = std::env::temp_dir().join(&safe_filename);
    std::fs::write(&dest_path, &buf)
        .map_err(|e| format!("Failed to save update installer to temp directory: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if safe_filename.to_lowercase().ends_with(".appimage") {
            let _ = std::fs::set_permissions(&dest_path, std::fs::Permissions::from_mode(0o755));
        }
    }

    if safe_filename.to_lowercase().ends_with(".msi") {
        Command::new("msiexec")
            .arg("/i")
            .arg(&dest_path)
            .spawn()
            .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
    } else {
        Command::new(&dest_path)
            .spawn()
            .map_err(|e| format!("Failed to launch update installer: {e}"))?;
    }

    let app_clone = app.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(450)).await;
        app_clone.exit(0);
    });

    Ok(dest_path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_semver_numeric_comparison_and_prefix_stripping() {
        assert_eq!(parse_semver_tuple("v0.2.0"), Some((0, 2, 0)));
        assert_eq!(parse_semver_tuple("0.10.3-beta1"), Some((0, 10, 3)));
        assert_eq!(parse_semver_tuple("invalid"), None);

        assert!(!is_newer_version("0.2.0", "v0.2.0"));
        assert!(!is_newer_version("0.2.0", "v0.1.9"));
        assert!(is_newer_version("0.2.0", "v0.2.1"));
        assert!(is_newer_version("0.2.0", "v0.10.0"));
    }

    #[test]
    fn test_select_best_release_asset_and_checksum_verification() {
        let assets = vec![
            GithubAsset {
                name: "FSAssist_0.2.0_x64_en-US.msi".into(),
                browser_download_url: "https://github.com/example/FSAssist.msi".into(),
                size: 8_000_000,
            },
            GithubAsset {
                name: "FSAssist_0.2.0_x64-setup.exe".into(),
                browser_download_url: "https://github.com/example/FSAssist-setup.exe".into(),
                size: 6_500_000,
            },
            GithubAsset {
                name: "checksums.txt".into(),
                browser_download_url: "https://github.com/example/checksums.txt".into(),
                size: 256,
            },
        ];

        let picked = select_best_installer_asset(&assets, "windows").unwrap();
        assert_eq!(picked.name, "FSAssist_0.2.0_x64-setup.exe");

        let payload = b"dummy-installer-binary-bytes";
        let mut hasher = Sha256::new();
        hasher.update(payload);
        let hex: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();

        let checksums_txt = format!(
            "{hex}  FSAssist_0.2.0_x64-setup.exe\n1111111111111111111111111111111111111111111111111111111111111111  FSAssist_0.2.0_x64_en-US.msi\n"
        );

        assert!(verify_sha256_from_checksums(
            payload,
            "FSAssist_0.2.0_x64-setup.exe",
            &checksums_txt
        )
        .is_ok());
        assert!(verify_sha256_from_checksums(
            b"tampered-bytes",
            "FSAssist_0.2.0_x64-setup.exe",
            &checksums_txt
        )
        .is_err());
    }

    #[test]
    fn test_version_0_2_0_installer_branding_and_terms_and_conditions() {
        let manifest_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        assert_eq!(env!("CARGO_PKG_VERSION"), "0.2.0");

        let pkg_json: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(manifest_dir.join("../package.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(pkg_json["version"].as_str(), Some("0.2.0"));

        let tauri_conf: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(manifest_dir.join("tauri.conf.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(tauri_conf["version"].as_str(), Some("0.2.0"));

        let bundle = &tauri_conf["bundle"];
        assert_eq!(bundle["publisher"].as_str(), Some("Absos"));
        assert!(bundle["copyright"]
            .as_str()
            .unwrap_or("")
            .contains("Absos"));
        assert_eq!(
            bundle["licenseFile"].as_str(),
            Some("TERMS_AND_CONDITIONS.txt")
        );
        assert_eq!(
            bundle["windows"]["nsis"]["installerIcon"].as_str(),
            Some("icons/icon.ico")
        );
        assert_eq!(
            bundle["windows"]["nsis"]["uninstallerIcon"].as_str(),
            Some("icons/icon.ico")
        );
        assert!(manifest_dir.join("icons/icon.ico").exists());

        let terms =
            std::fs::read_to_string(manifest_dir.join("TERMS_AND_CONDITIONS.txt")).unwrap();
        let lower = terms.to_lowercase();
        assert!(terms.contains("Absos"));
        assert!(lower.contains("not collect"));
        assert!(lower.contains("local"));
        assert!(lower.contains("reverse-engineer") || lower.contains("reverse engineer"));
        assert!(terms.contains("AS IS"));
        assert!(lower.contains("ownership"));
    }
}
