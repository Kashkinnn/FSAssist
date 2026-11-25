use crate::db::{get_app_state, set_app_state};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use uuid::Uuid;

pub const VENDOR_DEFAULT_SECRET_KEY: [u8; 32] = [
    0x46, 0x53, 0x41, 0x53, 0x53, 0x49, 0x53, 0x54, 0x2d, 0x42, 0x46, 0x50, 0x2d, 0x56, 0x45, 0x4e,
    0x44, 0x4f, 0x52, 0x2d, 0x4b, 0x45, 0x59, 0x2d, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x53, 0x45, 0x43,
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

pub fn mint_license_key(payload: &LicensePayload, secret_key_bytes: &[u8; 32]) -> String {
    let signing_key = SigningKey::from_bytes(secret_key_bytes);
    let json_bytes = serde_json::to_vec(payload).expect("serialize payload");
    let payload_b64 = URL_SAFE_NO_PAD.encode(&json_bytes);
    let sig: Signature = signing_key.sign(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(sig.to_bytes());
    format!("FSA-PRO-{payload_b64}.{sig_b64}")
}

pub fn verify_license_token(
    key_str: &str,
    expected_install_id: &str,
    secret_key_bytes: &[u8; 32],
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

    let signing_key = SigningKey::from_bytes(secret_key_bytes);
    let verifying_key = signing_key.verifying_key();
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
    let payload = verify_license_token(key_str, &install_id, &VENDOR_DEFAULT_SECRET_KEY)?;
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
    let lock_path = std::env::temp_dir().join(".fsassist_trial_lock");
    let file_used = lock_path.exists();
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
    let payload = LicensePayload {
        station: station_name.unwrap_or_else(|| "BFP Local Fire Station".to_string()),
        install_id: install_id.clone(),
        tier: "TRIAL".to_string(),
        issued_at: now.date_naive().format("%Y-%m-%d").to_string(),
        expires_at: (now.date_naive() + Duration::days(30))
            .format("%Y-%m-%d")
            .to_string(),
    };
    let key = mint_license_key(&payload, &VENDOR_DEFAULT_SECRET_KEY);

    // Permanently record trial consumption in both SQLite and OS lockfile before returning
    set_app_state(pool, "trial_used_at", &now_iso, &now_iso)
        .await
        .map_err(|e| e.to_string())?;
    let lock_path = std::env::temp_dir().join(".fsassist_trial_lock");
    let _ = std::fs::write(&lock_path, format!("{install_id}:{now_iso}"));

    activate_license_key(pool, &key, now).await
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

    let Some(stored_key) = get_app_state(pool, "license_key")
        .await
        .map_err(|e| e.to_string())?
    else {
        return Ok(SubscriptionStatus {
            tier: "FREE".to_string(),
            is_pro_active: false,
            trial_used,
            station_name,
            install_id,
            expires_at: None,
            days_remaining: None,
            status_state: LicenseState::Free,
            message: "Free Base Tier — Activate a monthly Pro key to unlock Auto-Texting & Client Editing.".to_string(),
        });
    };

    let Ok(payload) = verify_license_token(&stored_key, &install_id, &VENDOR_DEFAULT_SECRET_KEY)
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
    let today = now.date_naive();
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

    Ok(SubscriptionStatus {
        tier: "PRO".to_string(),
        is_pro_active: true,
        trial_used,
        station_name: payload.station,
        install_id,
        expires_at: Some(payload.expires_at),
        days_remaining: Some(days_remaining),
        status_state: LicenseState::ProActive,
        message: format!("Pro Monthly Active ({days_remaining} days remaining)"),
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
