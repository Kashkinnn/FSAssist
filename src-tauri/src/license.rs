use crate::db::{get_app_state, set_app_state};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::path::PathBuf;
use uuid::Uuid;

/// Ed25519 public verifying key ONLY (private signing key lives strictly in `tools/license-gen`).
pub const VENDOR_PUBLIC_KEY: [u8; 32] = [
    0x69, 0x3f, 0x9e, 0xe9, 0x8c, 0xa6, 0xdd, 0x24, 0xba, 0xa5, 0x6f, 0x42, 0x67, 0x5b, 0x73, 0xb2,
    0x62, 0x2a, 0x51, 0x07, 0x27, 0xf2, 0xdf, 0x8b, 0xe2, 0x16, 0x18, 0xd6, 0xbf, 0xa0, 0x2a, 0x7d,
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LicensePayload {
    pub station: String,
    pub install_id: String,
    pub tier: String,
    pub issued_at: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum LicenseState {
    Free,
    ProActive,
    Expired,
    ClockTampered,
    InvalidKey,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubscriptionStatus {
    pub tier: String,
    pub is_pro_active: bool,
    pub trial_used: bool,
    pub station_name: String,
    pub install_id: String,
    pub expires_at: Option<String>,
    pub days_remaining: Option<i64>,
    pub status_state: LicenseState,
    pub message: String,
}

fn persistent_trial_lock_path() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_DATA_HOME"))
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("com.bfp.fsassist").join(".fsassist_trial_lock")
}

pub async fn get_or_create_install_id(pool: &SqlitePool) -> Result<String, String> {
    if let Some(existing) = get_app_state(pool, "install_id")
        .await
        .map_err(|e| e.to_string())?
    {
        if !existing.trim().is_empty() {
            return Ok(existing);
        }
    }
    let raw = Uuid::new_v4().simple().to_string().to_uppercase();
    let id = format!("STN-{}-{}", &raw[0..4], &raw[4..8]);
    let now = Utc::now().to_rfc3339();
    set_app_state(pool, "install_id", &id, &now)
        .await
        .map_err(|e| e.to_string())?;
    Ok(id)
}

pub fn verify_license_token(
    key_str: &str,
    expected_install_id: &str,
    public_key_bytes: &[u8; 32],
) -> Result<LicensePayload, String> {
    let trimmed = key_str.trim();
    let body = trimmed
        .strip_prefix("FSA-PRO-")
        .ok_or_else(|| "License key must start with FSA-PRO-".to_string())?;
    let (payload_b64, sig_b64) = body
        .split_once('.')
        .ok_or_else(|| "Malformed license key format".to_string())?;

    let sig_bytes = URL_SAFE_NO_PAD
        .decode(sig_b64)
        .map_err(|_| "Invalid license signature encoding".to_string())?;
    let sig_array: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "Invalid Ed25519 signature length".to_string())?;
    let signature = Signature::from_bytes(&sig_array);

    let verifying_key = VerifyingKey::from_bytes(public_key_bytes)
        .map_err(|_| "Invalid embedded verifying key".to_string())?;
    verifying_key
        .verify(payload_b64.as_bytes(), &signature)
        .map_err(|_| "Invalid license signature".to_string())?;

    let payload_bytes = URL_SAFE_NO_PAD
        .decode(payload_b64)
        .map_err(|_| "Invalid license payload encoding".to_string())?;
    let payload: LicensePayload = serde_json::from_slice(&payload_bytes)
        .map_err(|_| "Invalid license payload JSON".to_string())?;

    if payload.install_id != "*" && payload.install_id != expected_install_id {
        return Err(format!(
            "Installation ID mismatch: key is bound to {}, this station is {}",
            payload.install_id, expected_install_id
        ));
    }

    Ok(payload)
}

async fn check_and_update_monotonic_clock(
    pool: &SqlitePool,
    now: DateTime<Utc>,
) -> Result<bool, String> {
    if let Some(max_str) = get_app_state(pool, "max_seen_utc")
        .await
        .map_err(|e| e.to_string())?
    {
        if let Ok(max_dt) = DateTime::parse_from_rfc3339(&max_str) {
            let max_utc = max_dt.with_timezone(&Utc);
            if now + Duration::hours(24) < max_utc {
                return Ok(false);
            }
            if now > max_utc {
                set_app_state(pool, "max_seen_utc", &now.to_rfc3339(), &now.to_rfc3339())
                    .await
                    .map_err(|e| e.to_string())?;
            }
            return Ok(true);
        }
    }
    set_app_state(pool, "max_seen_utc", &now.to_rfc3339(), &now.to_rfc3339())
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}

pub async fn activate_license_key(
    pool: &SqlitePool,
    key_str: &str,
    now: DateTime<Utc>,
) -> Result<SubscriptionStatus, String> {
    let install_id = get_or_create_install_id(pool).await?;
    let payload = verify_license_token(key_str, &install_id, &VENDOR_PUBLIC_KEY)?;
    let now_iso = now.to_rfc3339();
    set_app_state(pool, "license_key", key_str.trim(), &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    set_app_state(pool, "station_name", &payload.station, &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    set_app_state(pool, "max_seen_utc", &now_iso, &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    get_subscription_status(pool, now).await
}

pub async fn is_trial_used(pool: &SqlitePool) -> Result<bool, String> {
    let db_used = get_app_state(pool, "trial_used_at")
        .await
        .map_err(|e| e.to_string())?
        .is_some();
    let file_used = persistent_trial_lock_path().exists();
    Ok(db_used || file_used)
}

pub async fn activate_one_time_free_trial(
    pool: &SqlitePool,
    station_name: Option<String>,
    now: DateTime<Utc>,
) -> Result<SubscriptionStatus, String> {
    if !check_and_update_monotonic_clock(pool, now).await? {
        return Err(
            "System clock rollback detected. Cannot activate free trial.".to_string(),
        );
    }
    if is_trial_used(pool).await? {
        return Err(
            "The 30-day free trial has already been used on this station and cannot be activated again."
                .to_string(),
        );
    }

    let install_id = get_or_create_install_id(pool).await?;
    let now_iso = now.to_rfc3339();
    let expires_at = (now.date_naive() + Duration::days(30))
        .format("%Y-%m-%d")
        .to_string();
    let station = station_name.unwrap_or_else(|| "BFP Local Fire Station".to_string());

    set_app_state(pool, "trial_used_at", &now_iso, &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    set_app_state(pool, "trial_expires_at", &expires_at, &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    set_app_state(pool, "station_name", &station, &now_iso)
        .await
        .map_err(|e| e.to_string())?;

    let lock_path = persistent_trial_lock_path();
    if let Some(parent) = lock_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&lock_path, format!("{install_id}:{now_iso}:{expires_at}"));

    get_subscription_status(pool, now).await
}

pub async fn get_subscription_status(
    pool: &SqlitePool,
    now: DateTime<Utc>,
) -> Result<SubscriptionStatus, String> {
    let install_id = get_or_create_install_id(pool).await?;
    let trial_used = is_trial_used(pool).await?;
    let station_name = get_app_state(pool, "station_name")
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or_else(|| "BFP Local Fire Station".to_string());

    let clock_ok = check_and_update_monotonic_clock(pool, now).await?;
    if !clock_ok {
        return Ok(SubscriptionStatus {
            tier: "FREE".to_string(),
            is_pro_active: false,
            trial_used,
            station_name,
            install_id,
            expires_at: None,
            days_remaining: None,
            status_state: LicenseState::ClockTampered,
            message: "System clock rollback detected (>24h). Restore accurate system date/time or activate a fresh license key.".to_string(),
        });
    }

    let today = now.date_naive();

    // 1. Check paid Ed25519-signed license key first
    if let Some(stored_key) = get_app_state(pool, "license_key")
        .await
        .map_err(|e| e.to_string())?
    {
        let Ok(payload) = verify_license_token(&stored_key, &install_id, &VENDOR_PUBLIC_KEY)
        else {
            return Ok(SubscriptionStatus {
                tier: "FREE".to_string(),
                is_pro_active: false,
                trial_used,
                station_name,
                install_id,
                expires_at: None,
                days_remaining: None,
                status_state: LicenseState::InvalidKey,
                message: "Stored license key is invalid for this station.".to_string(),
            });
        };

        let exp_date = NaiveDate::parse_from_str(&payload.expires_at, "%Y-%m-%d")
            .map_err(|_| "Invalid expires_at date in license".to_string())?;
        let days_remaining = (exp_date - today).num_days();

        if days_remaining < 0 {
            return Ok(SubscriptionStatus {
                tier: "FREE".to_string(),
                is_pro_active: false,
                trial_used,
                station_name: payload.station,
                install_id,
                expires_at: Some(payload.expires_at),
                days_remaining: Some(days_remaining),
                status_state: LicenseState::Expired,
                message: format!("Pro subscription expired {} days ago.", days_remaining.abs()),
            });
        }

        return Ok(SubscriptionStatus {
            tier: "PRO".to_string(),
            is_pro_active: true,
            trial_used,
            station_name: payload.station,
            install_id,
            expires_at: Some(payload.expires_at),
            days_remaining: Some(days_remaining),
            status_state: LicenseState::ProActive,
            message: format!("Pro Monthly Active ({days_remaining} days remaining)"),
        });
    }

    // 2. Check active one-time 30-day free trial
    if let Some(trial_exp_str) = get_app_state(pool, "trial_expires_at")
        .await
        .map_err(|e| e.to_string())?
    {
        if let Ok(exp_date) = NaiveDate::parse_from_str(&trial_exp_str, "%Y-%m-%d") {
            let days_remaining = (exp_date - today).num_days();
            if days_remaining >= 0 {
                return Ok(SubscriptionStatus {
                    tier: "PRO".to_string(),
                    is_pro_active: true,
                    trial_used: true,
                    station_name,
                    install_id,
                    expires_at: Some(trial_exp_str),
                    days_remaining: Some(days_remaining),
                    status_state: LicenseState::ProActive,
                    message: format!("30-Day Free Trial Active ({days_remaining} days remaining)"),
                });
            }
            return Ok(SubscriptionStatus {
                tier: "FREE".to_string(),
                is_pro_active: false,
                trial_used: true,
                station_name,
                install_id,
                expires_at: Some(trial_exp_str),
                days_remaining: Some(days_remaining),
                status_state: LicenseState::Expired,
                message: format!(
                    "30-day free trial expired {} days ago. Activate a monthly Pro key to continue.",
                    days_remaining.abs()
                ),
            });
        }
    }

    Ok(SubscriptionStatus {
        tier: "FREE".to_string(),
        is_pro_active: false,
        trial_used,
        station_name,
        install_id,
        expires_at: None,
        days_remaining: None,
        status_state: LicenseState::Free,
        message: "Free Base Tier — Activate a monthly Pro key to unlock Auto-Texting & Client Editing.".to_string(),
    })
}

pub async fn require_pro_license(
    pool: &SqlitePool,
    now: DateTime<Utc>,
) -> Result<SubscriptionStatus, String> {
    let status = get_subscription_status(pool, now).await?;
    if !status.is_pro_active {
        return Err(format!("PRO subscription required: {}", status.message));
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    const TEST_VENDOR_SECRET: [u8; 32] = [
        0x46, 0x53, 0x41, 0x53, 0x53, 0x49, 0x53, 0x54, 0x2d, 0x42, 0x46, 0x50, 0x2d, 0x56, 0x45,
        0x4e, 0x44, 0x4f, 0x52, 0x2d, 0x4b, 0x45, 0x59, 0x2d, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x53,
        0x45, 0x43,
    ];

    fn mint_test_key(payload: &LicensePayload) -> String {
        let sk = SigningKey::from_bytes(&TEST_VENDOR_SECRET);
        let payload_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(payload).unwrap());
        let sig = sk.sign(payload_b64.as_bytes());
        format!("FSA-PRO-{payload_b64}.{}", URL_SAFE_NO_PAD.encode(sig.to_bytes()))
    }

    #[tokio::test]
    async fn test_public_key_verification_station_binding_and_clock_rollback() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let now = DateTime::parse_from_rfc3339("2026-11-25T10:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let install_id = get_or_create_install_id(&pool).await.unwrap();

        let wrong_station_key = mint_test_key(&LicensePayload {
            station: "Other".into(),
            install_id: "STN-0000-0000".into(),
            tier: "PRO".into(),
            issued_at: "2026-11-25".into(),
            expires_at: "2026-12-25".into(),
        });
        assert!(activate_license_key(&pool, &wrong_station_key, now).await.is_err());

        let valid_key = mint_test_key(&LicensePayload {
            station: "BFP Central".into(),
            install_id: install_id.clone(),
            tier: "PRO".into(),
            issued_at: "2026-11-25".into(),
            expires_at: "2026-12-25".into(),
        });
        let status = activate_license_key(&pool, &valid_key, now).await.unwrap();
        assert!(status.is_pro_active);
        assert_eq!(status.status_state, LicenseState::ProActive);

        let rolled_back = DateTime::parse_from_rfc3339("2026-11-20T10:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let tampered = get_subscription_status(&pool, rolled_back).await.unwrap();
        assert!(!tampered.is_pro_active);
        assert_eq!(tampered.status_state, LicenseState::ClockTampered);
    }
}
