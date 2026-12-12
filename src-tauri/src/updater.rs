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
    None
}

/// Only these installer types can be launched safely by `download_and_install_update`.
pub fn is_launchable_installer(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.ends_with(".exe") || lower.ends_with(".msi") || lower.ends_with(".appimage")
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

const RELEASE_PATH_PREFIX: &str = "/kashkinnn/fsassist/releases/download/";
const MAX_INSTALLER_BYTES: u64 = 300 * 1024 * 1024;

/// Accepts only https://github.com/Kashkinnn/FSAssist/releases/download/... URLs.
pub fn validate_release_url(raw: &str) -> Result<(), String> {
    let parsed = url::Url::parse(raw.trim())
        .map_err(|_| "Refusing to download update from an invalid URL.".to_string())?;
    let path = parsed.path().to_lowercase();
    let ok = parsed.scheme() == "https"
        && parsed.host_str() == Some("github.com")
        && parsed.port().is_none()
        && path.starts_with(RELEASE_PATH_PREFIX)
        && !path.split('/').any(|seg| seg == ".." || seg == ".");
    if ok {
        Ok(())
    } else {
        Err("Refusing to download update from an untrusted URL.".to_string())
    }
}

fn github_only_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        let host_ok = attempt.url().scheme() == "https"
            && matches!(
                attempt.url().host_str(),
                Some("github.com")
                    | Some("objects.githubusercontent.com")
                    | Some("release-assets.githubusercontent.com")
            );
        if attempt.previous().len() > 5 {
            attempt.error("too many redirects")
        } else if host_ok {
            attempt.follow()
        } else {
            attempt.stop()
        }
    });
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent(format!("FSAssist/{}", env!("CARGO_PKG_VERSION")))
        .redirect(policy)
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))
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
    validate_release_url(&asset_url)?;
    let checksum_url = checksum_url
        .filter(|c| !c.trim().is_empty())
        .ok_or_else(|| {
            "This release has no checksums.txt, so the installer cannot be verified. Update cancelled."
                .to_string()
        })?;
    validate_release_url(&checksum_url)?;

    let safe_filename: String = asset_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe_filename.is_empty() || !is_launchable_installer(&safe_filename) {
        return Err("Unsupported update installer type.".to_string());
    }

    let client = github_only_client(300)?;

    // Fetch the checksum list first so an unverifiable release fails fast.
    let cs_resp = client
        .get(&checksum_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch release checksums: {e}"))?;
    if !cs_resp.status().is_success() {
        return Err(format!(
            "Could not download checksums.txt (HTTP {}). Update cancelled.",
            cs_resp.status()
        ));
    }
    let checksums_txt = cs_resp
        .text()
        .await
        .map_err(|e| format!("Failed to read release checksums: {e}"))?;

    let mut resp = client
        .get(&asset_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update installer: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Update download failed with HTTP {}", resp.status()));
    }

    let total_bytes = resp.content_length();
    if total_bytes.map(|t| t > MAX_INSTALLER_BYTES).unwrap_or(false) {
        return Err("Update installer is larger than the 300 MB safety limit.".to_string());
    }
    let mut downloaded_bytes: u64 = 0;
    let mut buf: Vec<u8> =
        Vec::with_capacity(total_bytes.unwrap_or(8 * 1024 * 1024).min(64 * 1024 * 1024) as usize);

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Network interrupted while downloading update: {e}"))?
    {
        downloaded_bytes += chunk.len() as u64;
        if downloaded_bytes > MAX_INSTALLER_BYTES {
            return Err("Update installer exceeded the 300 MB safety limit.".to_string());
        }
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

    verify_sha256_from_checksums(&buf, &safe_filename, &checksums_txt)?;

    // Private per-update directory avoids pre-placed files in the shared temp folder.
    let dest_dir = std::env::temp_dir().join(format!("fsassist-update-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dest_dir)
        .map_err(|e| format!("Failed to create update folder: {e}"))?;
    let dest_path = dest_dir.join(&safe_filename);
    std::fs::write(&dest_path, &buf)
        .map_err(|e| format!("Failed to save update installer: {e}"))?;

    let lower = safe_filename.to_lowercase();
    if lower.ends_with(".msi") {
        Command::new("msiexec")
            .arg("/i")
            .arg(&dest_path)
            .spawn()
            .map_err(|e| format!("Failed to launch MSI installer: {e}"))?;
    } else {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&dest_path, std::fs::Permissions::from_mode(0o755));
        }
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
    fn test_version_installer_branding_and_terms_and_conditions() {
        let manifest_dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let expected_version = env!("CARGO_PKG_VERSION");
        assert_eq!(expected_version, "0.2.1");

        let pkg_json: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(manifest_dir.join("../package.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(pkg_json["version"].as_str(), Some(expected_version));

        let tauri_conf: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(manifest_dir.join("tauri.conf.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(tauri_conf["version"].as_str(), Some(expected_version));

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

    #[test]
    fn test_release_url_allowlist_rejects_untrusted_urls() {
        assert!(validate_release_url(
            "https://github.com/Kashkinnn/FSAssist/releases/download/v0.3.0/FSAssist_0.3.0_x64-setup.exe"
        )
        .is_ok());
        for bad in [
            "http://github.com/Kashkinnn/FSAssist/releases/download/v0.3.0/a.exe",
            "https://github.com/evil/FSAssist/releases/download/v0.3.0/a.exe",
            "https://github.com/Kashkinnn/FSAssist/../../evil/x/releases/download/a.exe",
            "https://github.com.evil.com/Kashkinnn/FSAssist/releases/download/v1/a.exe",
            "https://objects.githubusercontent.com/some/other/repo/a.exe",
            "https://github.com/Kashkinnn/FSAssist/archive/main.zip",
            "not a url",
        ] {
            assert!(validate_release_url(bad).is_err(), "should reject {bad}");
        }
    }

    #[test]
    fn test_asset_selection_never_falls_back_to_unknown_file_types() {
        let assets = vec![
            GithubAsset {
                name: "FSAssist.sig".into(),
                browser_download_url: "https://github.com/x/FSAssist.sig".into(),
                size: 10,
            },
            GithubAsset {
                name: "source.zip".into(),
                browser_download_url: "https://github.com/x/source.zip".into(),
                size: 10,
            },
        ];
        assert!(select_best_installer_asset(&assets, "windows").is_none());
    }

    #[test]
    fn test_installer_kind_is_limited_to_launchable_files() {
        assert!(is_launchable_installer("FSAssist_0.3.0_x64-setup.exe"));
        assert!(is_launchable_installer("FSAssist.msi"));
        assert!(is_launchable_installer("FSAssist.AppImage"));
        assert!(!is_launchable_installer("FSAssist.deb"));
        assert!(!is_launchable_installer("FSAssist.sig"));
    }
}
