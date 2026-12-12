use crate::db::{append_audit_log, get_app_state, set_app_state};
use crate::sms::{get_sms_config, send_raw_sms_via_hardware, SmsTransportMode};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use chrono::{DateTime, Duration, Utc};
use lettre::{
    message::{header::ContentType, Mailbox},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{FromRow, SqlitePool};
use std::sync::Mutex;

const SMTP_CONFIG_KEY: &str = "smtp_config";
const MAX_RESET_ATTEMPTS: i64 = 5;
const AUTH_LOCKOUT_KEY: &str = "auth_lockout";
const MAX_AUTH_FAILURES: u32 = 5;
const AUTH_LOCKOUT_MINUTES: i64 = 15;
const RESET_REQUEST_COOLDOWN_SECS: i64 = 60;
const MAX_RESET_REQUESTS_PER_HOUR: i64 = 5;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct AuthLockoutState {
    failures: u32,
    locked_until: Option<String>,
}

async fn load_lockout(pool: &SqlitePool) -> AuthLockoutState {
    get_app_state(pool, AUTH_LOCKOUT_KEY)
        .await
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

async fn save_lockout(pool: &SqlitePool, state: &AuthLockoutState, now: DateTime<Utc>) {
    if let Ok(raw) = serde_json::to_string(state) {
        let _ = set_app_state(pool, AUTH_LOCKOUT_KEY, &raw, &now.to_rfc3339()).await;
    }
}

/// Rejects sign-in / recovery-key attempts while the shared lockout is active.
async fn check_lockout(pool: &SqlitePool, now: DateTime<Utc>) -> Result<(), String> {
    let state = load_lockout(pool).await;
    if let Some(until) = state.locked_until.as_deref() {
        if let Ok(until_dt) = DateTime::parse_from_rfc3339(until) {
            let until_utc = until_dt.with_timezone(&Utc);
            if now < until_utc {
                let mins = ((until_utc - now).num_seconds() + 59) / 60;
                return Err(format!(
                    "Too many failed attempts. Try again in {mins} minute(s)."
                ));
            }
        }
    }
    Ok(())
}

async fn record_auth_failure(pool: &SqlitePool, now: DateTime<Utc>) {
    let mut state = load_lockout(pool).await;
    state.failures += 1;
    if state.failures >= MAX_AUTH_FAILURES {
        state.failures = 0;
        state.locked_until = Some((now + Duration::minutes(AUTH_LOCKOUT_MINUTES)).to_rfc3339());
    }
    save_lockout(pool, &state, now).await;
}

async fn clear_auth_failures(pool: &SqlitePool, now: DateTime<Utc>) {
    save_lockout(pool, &AuthLockoutState::default(), now).await;
}

/// 60-second cooldown between reset-code requests and at most 5 per rolling hour.
pub async fn enforce_reset_request_limits(
    pool: &SqlitePool,
    now: DateTime<Utc>,
) -> Result<(), String> {
    let newest: Option<(Option<String>,)> =
        sqlx::query_as("SELECT MAX(created_at) FROM password_reset_challenges")
            .fetch_optional(pool)
            .await
            .map_err(|e| e.to_string())?;
    if let Some((Some(ts),)) = newest {
        if let Ok(dt) = DateTime::parse_from_rfc3339(&ts) {
            if now < dt.with_timezone(&Utc) + Duration::seconds(RESET_REQUEST_COOLDOWN_SECS) {
                return Err("Please wait 60 seconds before requesting another code.".to_string());
            }
        }
    }
    let hour_ago = (now - Duration::hours(1)).to_rfc3339();
    let (count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM password_reset_challenges WHERE created_at > ?")
            .bind(&hour_ago)
            .fetch_one(pool)
            .await
            .map_err(|e| e.to_string())?;
    if count >= MAX_RESET_REQUESTS_PER_HOUR {
        return Err(
            "Too many code requests this hour. Please use your Emergency Recovery Key or try again later."
                .to_string(),
        );
    }
    Ok(())
}

pub struct AuthSession(pub Mutex<bool>);

impl Default for AuthSession {
    fn default() -> Self {
        Self(Mutex::new(false))
    }
}

impl AuthSession {
    pub fn is_authenticated(&self) -> bool {
        *self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn set_authenticated(&self, value: bool) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = value;
    }

    pub fn require_authenticated(&self) -> Result<(), String> {
        if self.is_authenticated() {
            Ok(())
        } else {
            Err("Authentication required. Please sign in as Station Admin.".to_string())
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminProfile {
    pub display_name: String,
    pub username: String,
    pub email: String,
    pub mobile_number: String,
    pub masked_email: String,
    pub masked_mobile: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthStatus {
    pub has_admin: bool,
    pub is_authenticated: bool,
    pub admin: Option<AdminProfile>,
    pub smtp_configured: bool,
    pub sms_hardware_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub from_name: String,
    pub has_password: bool,
}

impl Default for SmtpConfig {
    fn default() -> Self {
        Self {
            host: "smtp.gmail.com".to_string(),
            port: 587,
            username: String::new(),
            from_name: "FSAssist Local Security".to_string(),
            has_password: false,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SmtpConfigInput {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub app_password: String,
    pub from_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub app_password: String,
    pub from_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterAdminInput {
    pub display_name: String,
    pub username: String,
    pub email: String,
    pub mobile_number: String,
    pub password: String,
    pub smtp: Option<SmtpConfigInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegisterAdminResult {
    pub status: AuthStatus,
    pub recovery_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateAdminProfileInput {
    pub display_name: String,
    pub username: String,
    pub email: String,
    pub mobile_number: String,
}

#[derive(Debug, Clone, FromRow)]
struct AdminRow {
    pub display_name: String,
    pub username: String,
    pub email: String,
    pub mobile_number: String,
    pub password_hash: String,
    pub recovery_key_hash: String,
}

#[derive(Debug, Clone, FromRow)]
struct ChallengeRow {
    pub id: i64,
    pub code_hash: String,
    pub expires_at: String,
    pub attempts: i64,
}

fn hash_secret_argon2(secret: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(secret.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| format!("Password hashing error: {e}"))
}

fn verify_secret_argon2(secret: &str, hash_str: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash_str) else {
        return false;
    };
    Argon2::default()
        .verify_password(secret.as_bytes(), &parsed)
        .is_ok()
}

fn hash_reset_code(code: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"fsassist-reset-v1:");
    hasher.update(code.trim().as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn normalize_recovery_key(raw: &str) -> String {
    raw.trim()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_uppercase()
}

fn generate_recovery_key() -> String {
    const CHARSET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    let mut seg = || -> String {
        (0..4)
            .map(|_| {
                let idx = rng.gen_range(0..CHARSET.len());
                CHARSET[idx] as char
            })
            .collect()
    };
    format!("FSA-REC-{}-{}-{}", seg(), seg(), seg())
}

pub fn mask_email(email: &str) -> String {
    let trimmed = email.trim();
    let Some((local, domain)) = trimmed.split_once('@') else {
        return "***".to_string();
    };
    let prefix: String = local.chars().take(2).collect();
    format!("{prefix}***@{domain}")
}

pub fn mask_mobile(mobile: &str) -> String {
    let digits: String = mobile
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    if digits.len() < 7 {
        return String::new();
    }
    let start: String = digits.chars().take(4).collect();
    let end: String = digits
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{start}***{end}")
}

fn validate_password(password: &str) -> Result<(), String> {
    if password.chars().count() < 8 {
        return Err("Password must be at least 8 characters long.".to_string());
    }
    Ok(())
}

fn validate_email(email: &str) -> Result<String, String> {
    let cleaned = email.trim().to_lowercase();
    if !cleaned.contains('@') || cleaned.starts_with('@') || cleaned.ends_with('@') {
        return Err("Please enter a valid admin email address.".to_string());
    }
    Ok(cleaned)
}

async fn fetch_admin_row(pool: &SqlitePool) -> Result<Option<AdminRow>, String> {
    sqlx::query_as(
        "SELECT display_name, username, email, mobile_number, password_hash, recovery_key_hash
         FROM station_admin WHERE id = 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Failed to query station admin: {e}"))
}

async fn load_stored_smtp(pool: &SqlitePool) -> Result<Option<StoredSmtpConfig>, String> {
    if let Some(raw) = get_app_state(pool, SMTP_CONFIG_KEY)
        .await
        .map_err(|e| e.to_string())?
    {
        if let Ok(cfg) = serde_json::from_str::<StoredSmtpConfig>(&raw) {
            return Ok(Some(cfg));
        }
    }
    Ok(None)
}

fn is_smtp_ready(cfg: &Option<StoredSmtpConfig>) -> bool {
    cfg.as_ref()
        .map(|c| {
            !c.host.trim().is_empty()
                && !c.username.trim().is_empty()
                && !c.app_password.trim().is_empty()
        })
        .unwrap_or(false)
}

pub async fn get_auth_status(
    pool: &SqlitePool,
    session: &AuthSession,
) -> Result<AuthStatus, String> {
    let row = fetch_admin_row(pool).await?;
    let smtp = load_stored_smtp(pool).await?;
    let sms_cfg = get_sms_config(pool).await?;
    let is_auth = row.is_some() && session.is_authenticated();

    let admin = row.as_ref().map(|r| AdminProfile {
        display_name: r.display_name.clone(),
        username: r.username.clone(),
        email: if is_auth {
            r.email.clone()
        } else {
            String::new()
        },
        mobile_number: if is_auth {
            r.mobile_number.clone()
        } else {
            String::new()
        },
        masked_email: mask_email(&r.email),
        masked_mobile: mask_mobile(&r.mobile_number),
    });

    let sms_hardware_ready = row
        .as_ref()
        .map(|r| !r.mobile_number.trim().is_empty() && sms_cfg.mode != SmsTransportMode::Simulator)
        .unwrap_or(false);

    Ok(AuthStatus {
        has_admin: row.is_some(),
        is_authenticated: is_auth,
        admin,
        smtp_configured: is_smtp_ready(&smtp),
        sms_hardware_ready,
    })
}

pub async fn register_admin(
    pool: &SqlitePool,
    session: &AuthSession,
    input: RegisterAdminInput,
    now: DateTime<Utc>,
) -> Result<RegisterAdminResult, String> {
    if fetch_admin_row(pool).await?.is_some() {
        return Err("A Station Admin account already exists on this workstation.".to_string());
    }
    let display_name = input.display_name.trim().to_string();
    if display_name.is_empty() {
        return Err("Admin Name / Rank is required.".to_string());
    }
    let username = input.username.trim().to_lowercase();
    if username.len() < 3 {
        return Err("Username must be at least 3 characters.".to_string());
    }
    let email = validate_email(&input.email)?;
    validate_password(&input.password)?;
    let mobile = input.mobile_number.trim().to_string();

    let password_hash = hash_secret_argon2(&input.password)?;
    let recovery_key = generate_recovery_key();
    let recovery_key_hash = hash_secret_argon2(&normalize_recovery_key(&recovery_key))?;
    let now_iso = now.to_rfc3339();

    sqlx::query(
        "INSERT INTO station_admin (
            id, display_name, username, email, mobile_number,
            password_hash, recovery_key_hash, created_at, updated_at
        ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&display_name)
    .bind(&username)
    .bind(&email)
    .bind(&mobile)
    .bind(&password_hash)
    .bind(&recovery_key_hash)
    .bind(&now_iso)
    .bind(&now_iso)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to create Station Admin account: {e}"))?;

    if let Some(smtp_in) = input.smtp {
        if !smtp_in.username.trim().is_empty() || !smtp_in.app_password.trim().is_empty() {
            let _ = save_smtp_config(pool, smtp_in, now).await;
        }
    }

    session.set_authenticated(true);
    let _ = append_audit_log(
        pool,
        "ADMIN_REGISTERED",
        "AUTH",
        &display_name,
        &format!("Created local Station Admin account ({username})."),
        &now_iso,
    )
    .await;

    let status = get_auth_status(pool, session).await?;
    Ok(RegisterAdminResult {
        status,
        recovery_key,
    })
}

pub async fn login_admin(
    pool: &SqlitePool,
    session: &AuthSession,
    identifier: &str,
    password: &str,
    now: DateTime<Utc>,
) -> Result<AuthStatus, String> {
    let Some(row) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account is set up yet.".to_string());
    };
    check_lockout(pool, now).await?;
    let ident = identifier.trim().to_lowercase();
    let matches_ident = ident == row.username.to_lowercase() || ident == row.email.to_lowercase();
    let now_iso = now.to_rfc3339();

    if !matches_ident || !verify_secret_argon2(password, &row.password_hash) {
        let _ = append_audit_log(
            pool,
            "AUTH_LOGIN_FAILED",
            "AUTH",
            &row.username,
            "Failed Station Admin sign-in attempt.",
            &now_iso,
        )
        .await;
        record_auth_failure(pool, now).await;
        return Err("Invalid username/email or password.".to_string());
    }

    clear_auth_failures(pool, now).await;
    session.set_authenticated(true);
    let _ = append_audit_log(
        pool,
        "AUTH_LOGIN_SUCCESS",
        "AUTH",
        &row.display_name,
        &format!("Signed in as Station Admin ({}).", row.username),
        &now_iso,
    )
    .await;

    get_auth_status(pool, session).await
}

pub async fn change_admin_password(
    pool: &SqlitePool,
    current_password: &str,
    new_password: &str,
    now: DateTime<Utc>,
) -> Result<(), String> {
    let Some(row) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    if !verify_secret_argon2(current_password, &row.password_hash) {
        return Err("Current password is incorrect.".to_string());
    }
    validate_password(new_password)?;
    let new_hash = hash_secret_argon2(new_password)?;
    let now_iso = now.to_rfc3339();

    sqlx::query("UPDATE station_admin SET password_hash = ?, updated_at = ? WHERE id = 1")
        .bind(&new_hash)
        .bind(&now_iso)
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to update password: {e}"))?;

    let _ = append_audit_log(
        pool,
        "ADMIN_PASSWORD_CHANGED",
        "AUTH",
        &row.display_name,
        "Updated Station Admin password from Settings.",
        &now_iso,
    )
    .await;
    Ok(())
}

pub async fn update_admin_profile(
    pool: &SqlitePool,
    session: &AuthSession,
    input: UpdateAdminProfileInput,
    now: DateTime<Utc>,
) -> Result<AuthStatus, String> {
    if fetch_admin_row(pool).await?.is_none() {
        return Err("No Station Admin account found.".to_string());
    }
    let display_name = input.display_name.trim().to_string();
    if display_name.is_empty() {
        return Err("Admin Name / Rank is required.".to_string());
    }
    let username = input.username.trim().to_lowercase();
    if username.len() < 3 {
        return Err("Username must be at least 3 characters.".to_string());
    }
    let email = validate_email(&input.email)?;
    let mobile = input.mobile_number.trim().to_string();
    let now_iso = now.to_rfc3339();

    sqlx::query(
        "UPDATE station_admin
         SET display_name = ?, username = ?, email = ?, mobile_number = ?, updated_at = ?
         WHERE id = 1",
    )
    .bind(&display_name)
    .bind(&username)
    .bind(&email)
    .bind(&mobile)
    .bind(&now_iso)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to update admin profile: {e}"))?;

    let _ = append_audit_log(
        pool,
        "ADMIN_PROFILE_UPDATED",
        "AUTH",
        &display_name,
        &format!("Updated Station Admin profile ({username}, {email})."),
        &now_iso,
    )
    .await;

    get_auth_status(pool, session).await
}

pub async fn regenerate_recovery_key(
    pool: &SqlitePool,
    current_password: &str,
    now: DateTime<Utc>,
) -> Result<String, String> {
    let Some(row) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    if !verify_secret_argon2(current_password, &row.password_hash) {
        return Err("Current password is incorrect.".to_string());
    }
    let new_key = generate_recovery_key();
    let new_hash = hash_secret_argon2(&normalize_recovery_key(&new_key))?;
    let now_iso = now.to_rfc3339();

    sqlx::query("UPDATE station_admin SET recovery_key_hash = ?, updated_at = ? WHERE id = 1")
        .bind(&new_hash)
        .bind(&now_iso)
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to regenerate recovery key: {e}"))?;

    let _ = append_audit_log(
        pool,
        "ADMIN_RECOVERY_KEY_ROTATED",
        "AUTH",
        &row.display_name,
        "Regenerated Emergency Recovery Key.",
        &now_iso,
    )
    .await;
    Ok(new_key)
}

pub async fn get_smtp_config(pool: &SqlitePool) -> Result<SmtpConfig, String> {
    if let Some(stored) = load_stored_smtp(pool).await? {
        return Ok(SmtpConfig {
            host: stored.host,
            port: stored.port,
            username: stored.username,
            from_name: stored.from_name,
            has_password: !stored.app_password.trim().is_empty(),
        });
    }
    Ok(SmtpConfig::default())
}

pub async fn save_smtp_config(
    pool: &SqlitePool,
    input: SmtpConfigInput,
    now: DateTime<Utc>,
) -> Result<SmtpConfig, String> {
    let existing = load_stored_smtp(pool).await?;
    let app_password = if input.app_password.trim().is_empty() {
        existing.map(|e| e.app_password).unwrap_or_default()
    } else {
        input.app_password.trim().to_string()
    };
    let host = if input.host.trim().is_empty() {
        "smtp.gmail.com".to_string()
    } else {
        input.host.trim().to_string()
    };
    let port = if input.port == 0 { 587 } else { input.port };
    let from_name = if input.from_name.trim().is_empty() {
        "FSAssist Local Security".to_string()
    } else {
        input.from_name.trim().to_string()
    };

    let stored = StoredSmtpConfig {
        host,
        port,
        username: input.username.trim().to_string(),
        app_password,
        from_name,
    };
    let raw = serde_json::to_string(&stored).map_err(|e| e.to_string())?;
    let now_iso = now.to_rfc3339();
    set_app_state(pool, SMTP_CONFIG_KEY, &raw, &now_iso)
        .await
        .map_err(|e| e.to_string())?;

    get_smtp_config(pool).await
}

async fn send_local_smtp_email(
    smtp: &StoredSmtpConfig,
    to_email: &str,
    subject: &str,
    body: &str,
) -> Result<(), String> {
    let from_addr = format!("{} <{}>", smtp.from_name.trim(), smtp.username.trim());
    let from_box: Mailbox = from_addr
        .parse()
        .or_else(|_| smtp.username.trim().parse())
        .map_err(|e| format!("Invalid sender email '{}': {e}", smtp.username))?;
    let to_box: Mailbox = to_email
        .trim()
        .parse()
        .map_err(|e| format!("Invalid recipient email '{to_email}': {e}"))?;

    let email = Message::builder()
        .from(from_box)
        .to(to_box)
        .subject(subject)
        .header(ContentType::TEXT_PLAIN)
        .body(body.to_string())
        .map_err(|e| format!("Failed to construct email: {e}"))?;

    let creds = Credentials::new(smtp.username.trim().to_string(), smtp.app_password.clone());

    let mailer = if smtp.port == 465 {
        AsyncSmtpTransport::<Tokio1Executor>::relay(smtp.host.trim())
            .map_err(|e| format!("SMTP TLS relay error: {e}"))?
            .port(smtp.port)
            .credentials(creds)
            .build()
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(smtp.host.trim())
            .map_err(|e| format!("SMTP STARTTLS relay error: {e}"))?
            .port(smtp.port)
            .credentials(creds)
            .build()
    };

    mailer
        .send(email)
        .await
        .map_err(|e| format!("SMTP send failed ({}:{}): {e}", smtp.host, smtp.port))?;
    Ok(())
}

pub async fn send_test_smtp_email(pool: &SqlitePool) -> Result<String, String> {
    let Some(admin) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    let smtp = load_stored_smtp(pool).await?;
    if !is_smtp_ready(&smtp) {
        return Err(
            "Local SMTP is incomplete. Enter SMTP Host, Sender Email, and App Password first."
                .to_string(),
        );
    }
    let smtp = smtp.unwrap();
    send_local_smtp_email(
        &smtp,
        &admin.email,
        "FSAssist Local Email Test",
        "Your FSAssist local SMTP configuration is working. Password reset verification codes will be delivered to this address.",
    )
    .await?;
    Ok(format!("Test email sent to {}.", admin.email))
}

pub async fn create_reset_challenge_internal(
    pool: &SqlitePool,
    channel: &str,
    now: DateTime<Utc>,
) -> Result<String, String> {
    let norm_channel = channel.trim().to_uppercase();
    let code_num: u32 = rand::thread_rng().gen_range(100_000..=999_999);
    let code = format!("{code_num:06}");
    let code_hash = hash_reset_code(&code);
    let expires_at = (now + Duration::minutes(10)).to_rfc3339();
    let now_iso = now.to_rfc3339();

    // Invalidate previous unused challenges for this channel
    sqlx::query("UPDATE password_reset_challenges SET used = 1 WHERE channel = ? AND used = 0")
        .bind(&norm_channel)
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to expire prior challenges: {e}"))?;

    sqlx::query(
        "INSERT INTO password_reset_challenges (channel, code_hash, expires_at, attempts, used, created_at)
         VALUES (?, ?, ?, 0, 0, ?)",
    )
    .bind(&norm_channel)
    .bind(&code_hash)
    .bind(&expires_at)
    .bind(&now_iso)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to store reset challenge: {e}"))?;

    Ok(code)
}

pub async fn request_password_reset_code(
    pool: &SqlitePool,
    channel: &str,
    now: DateTime<Utc>,
) -> Result<String, String> {
    let Some(admin) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    let norm_channel = channel.trim().to_uppercase();
    enforce_reset_request_limits(pool, now).await?;

    match norm_channel.as_str() {
        "EMAIL" => {
            let smtp = load_stored_smtp(pool).await?;
            if !is_smtp_ready(&smtp) {
                return Err(
                    "Local SMTP email is not configured on this station PC. Please use Station SMS Code or your Emergency Recovery Key."
                        .to_string(),
                );
            }
            let code = create_reset_challenge_internal(pool, "EMAIL", now).await?;
            let body = format!(
                "Hello {},\n\nYour FSAssist Station Admin password reset code is:\n\n    {}\n\nThis 6-digit code expires in 10 minutes. If you did not request a password reset on this workstation, ignore this message.\n\n— FSAssist Local Security",
                admin.display_name, code
            );
            send_local_smtp_email(
                &smtp.unwrap(),
                &admin.email,
                "FSAssist Password Reset Verification Code",
                &body,
            )
            .await?;
            Ok(format!(
                "Sent 6-digit verification code to {}.",
                mask_email(&admin.email)
            ))
        }
        "SMS" => {
            if admin.mobile_number.trim().is_empty() {
                return Err(
                    "No Admin mobile number is saved on this account. Please use Email Code or your Emergency Recovery Key."
                        .to_string(),
                );
            }
            // Validate real hardware BEFORE creating or mentioning any code
            let sms_cfg = get_sms_config(pool).await?;
            if sms_cfg.mode == SmsTransportMode::Simulator {
                return Err(
                    "No real SMS hardware connected (SMS mode is currently set to Simulator). Connect your station Android phone or USB GSM modem, or reset using Email Code or your Emergency Recovery Key."
                        .to_string(),
                );
            }
            let code = create_reset_challenge_internal(pool, "SMS", now).await?;
            let msg = format!(
                "FSAssist Security: Your Station Admin password reset code is {code} (valid for 10 minutes)."
            );
            send_raw_sms_via_hardware(pool, &admin.mobile_number, &msg).await?;
            Ok(format!(
                "Sent 6-digit SMS code to {}.",
                mask_mobile(&admin.mobile_number)
            ))
        }
        _ => Err(format!("Unsupported reset channel: {channel}")),
    }
}

pub async fn reset_password_with_code(
    pool: &SqlitePool,
    session: &AuthSession,
    channel: &str,
    code: &str,
    new_password: &str,
    now: DateTime<Utc>,
) -> Result<AuthStatus, String> {
    let Some(admin) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    validate_password(new_password)?;
    let norm_channel = channel.trim().to_uppercase();

    let challenge: Option<ChallengeRow> = sqlx::query_as(
        "SELECT id, code_hash, expires_at, attempts
         FROM password_reset_challenges
         WHERE channel = ? AND used = 0
         ORDER BY id DESC LIMIT 1",
    )
    .bind(&norm_channel)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Failed to read reset challenge: {e}"))?;

    let Some(ch) = challenge else {
        return Err("No active verification code found. Please request a new code.".to_string());
    };

    let expires_dt = DateTime::parse_from_rfc3339(&ch.expires_at)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| "Stored challenge timestamp is invalid.".to_string())?;

    if now > expires_dt || ch.attempts >= MAX_RESET_ATTEMPTS {
        let _ = sqlx::query("UPDATE password_reset_challenges SET used = 1 WHERE id = ?")
            .bind(ch.id)
            .execute(pool)
            .await;
        return Err(
            "This verification code has expired or exceeded the maximum attempts. Please request a new code."
                .to_string(),
        );
    }

    // Count this guess atomically so parallel requests cannot exceed the attempt cap.
    let bumped = sqlx::query(
        "UPDATE password_reset_challenges SET attempts = attempts + 1
         WHERE id = ? AND used = 0 AND attempts < ?",
    )
    .bind(ch.id)
    .bind(MAX_RESET_ATTEMPTS)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    if bumped.rows_affected() == 0 {
        return Err(
            "This verification code has expired or exceeded the maximum attempts. Please request a new code."
                .to_string(),
        );
    }

    if hash_reset_code(code) != ch.code_hash {
        if ch.attempts + 1 >= MAX_RESET_ATTEMPTS {
            return Err(
                "Too many incorrect attempts. This verification code has been invalidated."
                    .to_string(),
            );
        }
        return Err("Invalid 6-digit verification code.".to_string());
    }

    let new_hash = hash_secret_argon2(new_password)?;
    let now_iso = now.to_rfc3339();

    let consumed = sqlx::query(
        "UPDATE password_reset_challenges SET used = 1 WHERE id = ? AND used = 0",
    )
    .bind(ch.id)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    if consumed.rows_affected() == 0 {
        return Err("This verification code was already used. Please request a new code.".to_string());
    }

    sqlx::query("UPDATE station_admin SET password_hash = ?, updated_at = ? WHERE id = 1")
        .bind(&new_hash)
        .bind(&now_iso)
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to save new password: {e}"))?;

    session.set_authenticated(true);
    let _ = append_audit_log(
        pool,
        "ADMIN_PASSWORD_RESET",
        "AUTH",
        &admin.display_name,
        &format!("Reset Station Admin password using {norm_channel} verification code."),
        &now_iso,
    )
    .await;

    get_auth_status(pool, session).await
}

pub async fn reset_password_with_recovery_key(
    pool: &SqlitePool,
    session: &AuthSession,
    recovery_key: &str,
    new_password: &str,
    now: DateTime<Utc>,
) -> Result<RegisterAdminResult, String> {
    let Some(admin) = fetch_admin_row(pool).await? else {
        return Err("No Station Admin account found.".to_string());
    };
    check_lockout(pool, now).await?;
    validate_password(new_password)?;

    let normalized_input = normalize_recovery_key(recovery_key);
    if !verify_secret_argon2(&normalized_input, &admin.recovery_key_hash) {
        record_auth_failure(pool, now).await;
        return Err("Invalid Emergency Recovery Key.".to_string());
    }
    clear_auth_failures(pool, now).await;

    let new_password_hash = hash_secret_argon2(new_password)?;
    let rotated_key = generate_recovery_key();
    let rotated_key_hash = hash_secret_argon2(&normalize_recovery_key(&rotated_key))?;
    let now_iso = now.to_rfc3339();

    sqlx::query(
        "UPDATE station_admin
         SET password_hash = ?, recovery_key_hash = ?, updated_at = ?
         WHERE id = 1",
    )
    .bind(&new_password_hash)
    .bind(&rotated_key_hash)
    .bind(&now_iso)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to reset password with recovery key: {e}"))?;

    session.set_authenticated(true);
    let _ = append_audit_log(
        pool,
        "ADMIN_RECOVERY_RESET",
        "AUTH",
        &admin.display_name,
        "Reset Station Admin password with Emergency Recovery Key and rotated recovery key.",
        &now_iso,
    )
    .await;

    let status = get_auth_status(pool, session).await?;
    Ok(RegisterAdminResult {
        status,
        recovery_key: rotated_key,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_register_login_logout_and_change_password() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let session = AuthSession::default();
        let now = Utc::now();

        let initial = get_auth_status(&pool, &session).await.unwrap();
        assert!(!initial.has_admin);
        assert!(!initial.is_authenticated);
        assert!(session.require_authenticated().is_err());

        let reg = register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "SFO2 Marco Reyes".into(),
                username: "Admin.Poblacion".into(),
                email: "marco.reyes@bfp.gov.ph".into(),
                mobile_number: "09175550100".into(),
                password: "FireStation#2026".into(),
                smtp: None,
            },
            now,
        )
        .await
        .unwrap();

        assert!(reg.recovery_key.starts_with("FSA-REC-"));
        assert!(reg.status.has_admin);
        assert!(reg.status.is_authenticated);
        assert!(session.require_authenticated().is_ok());

        // Second registration attempt must fail
        assert!(register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "Duplicate".into(),
                username: "dup".into(),
                email: "dup@bfp.gov.ph".into(),
                mobile_number: "".into(),
                password: "Password#123".into(),
                smtp: None,
            },
            now,
        )
        .await
        .is_err());

        // Logout locks session
        session.set_authenticated(false);
        assert!(session.require_authenticated().is_err());

        // Wrong password fails
        assert!(login_admin(&pool, &session, "admin.poblacion", "WrongPass123", now)
            .await
            .is_err());
        assert!(!session.is_authenticated());

        // Login by email works
        let logged = login_admin(
            &pool,
            &session,
            "marco.reyes@bfp.gov.ph",
            "FireStation#2026",
            now,
        )
        .await
        .unwrap();
        assert!(logged.is_authenticated);

        // Change password
        change_admin_password(&pool, "FireStation#2026", "NewBlaze#2027", now)
            .await
            .unwrap();
        session.set_authenticated(false);
        assert!(
            login_admin(&pool, &session, "admin.poblacion", "FireStation#2026", now)
                .await
                .is_err()
        );
        assert!(
            login_admin(&pool, &session, "admin.poblacion", "NewBlaze#2027", now)
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    async fn test_recovery_key_reset_and_rotation() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let session = AuthSession::default();
        let now = Utc::now();

        let reg = register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "SFO1 Cruz".into(),
                username: "cruz".into(),
                email: "cruz@bfp.gov.ph".into(),
                mobile_number: "09175550199".into(),
                password: "InitialPassword#1".into(),
                smtp: None,
            },
            now,
        )
        .await
        .unwrap();
        let first_key = reg.recovery_key;
        session.set_authenticated(false);

        // Reset with recovery key rotates key and sets new password
        let rotated = reset_password_with_recovery_key(
            &pool,
            &session,
            &first_key.to_lowercase(),
            "RecoveredPass#2026",
            now,
        )
        .await
        .unwrap();

        assert_ne!(rotated.recovery_key, first_key);
        assert!(rotated.status.is_authenticated);

        // Old recovery key must no longer work
        session.set_authenticated(false);
        assert!(reset_password_with_recovery_key(
            &pool,
            &session,
            &first_key,
            "AnotherPass#2026",
            now,
        )
        .await
        .is_err());

        // New password logs in
        assert!(
            login_admin(&pool, &session, "cruz", "RecoveredPass#2026", now)
                .await
                .is_ok()
        );
    }

    #[tokio::test]
    async fn test_reset_code_expiry_and_five_attempt_lockout() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let session = AuthSession::default();
        let now = Utc::now();

        register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "FO3 Lim".into(),
                username: "lim".into(),
                email: "lim@bfp.gov.ph".into(),
                mobile_number: "09185550111".into(),
                password: "StationPass#11".into(),
                smtp: None,
            },
            now,
        )
        .await
        .unwrap();
        session.set_authenticated(false);

        // Expired challenge (> 10 minutes) must reject even with right code
        let code1 = create_reset_challenge_internal(&pool, "EMAIL", now)
            .await
            .unwrap();
        assert_eq!(code1.len(), 6);
        assert!(reset_password_with_code(
            &pool,
            &session,
            "EMAIL",
            &code1,
            "UpdatedPass#22",
            now + Duration::minutes(11),
        )
        .await
        .is_err());

        // 5 wrong attempts must invalidate challenge so 6th attempt with real code fails
        let code2 = create_reset_challenge_internal(&pool, "EMAIL", now)
            .await
            .unwrap();
        for _ in 0..5 {
            let _ = reset_password_with_code(
                &pool,
                &session,
                "EMAIL",
                "000000",
                "UpdatedPass#22",
                now + Duration::minutes(1),
            )
            .await;
        }
        assert!(reset_password_with_code(
            &pool,
            &session,
            "EMAIL",
            &code2,
            "UpdatedPass#22",
            now + Duration::minutes(2),
        )
        .await
        .is_err());

        // Fresh valid challenge succeeds within 10 minutes
        let code3 = create_reset_challenge_internal(&pool, "EMAIL", now)
            .await
            .unwrap();
        let res = reset_password_with_code(
            &pool,
            &session,
            "EMAIL",
            &code3,
            "UpdatedPass#33",
            now + Duration::minutes(3),
        )
        .await
        .unwrap();
        assert!(res.is_authenticated);
    }

    #[tokio::test]
    async fn test_sms_reset_rejects_simulator_mode_without_leaking_code() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let session = AuthSession::default();
        let now = Utc::now();

        register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "FO2 Dizon".into(),
                username: "dizon".into(),
                email: "dizon@bfp.gov.ph".into(),
                mobile_number: "09175550144".into(),
                password: "StationPass#99".into(),
                smtp: None,
            },
            now,
        )
        .await
        .unwrap();
        session.set_authenticated(false);

        let err = request_password_reset_code(&pool, "SMS", now)
            .await
            .unwrap_err();
        assert!(
            err.to_lowercase().contains("hardware") || err.to_lowercase().contains("simulator")
        );
    }

    #[tokio::test]
    async fn test_login_and_recovery_key_share_failed_attempt_lockout() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let session = AuthSession::default();
        let now = Utc::now();
        let reg = register_admin(
            &pool,
            &session,
            RegisterAdminInput {
                display_name: "FO1 Ramos".into(),
                username: "ramos".into(),
                email: "ramos@bfp.gov.ph".into(),
                mobile_number: "".into(),
                password: "StationPass#55".into(),
                smtp: None,
            },
            now,
        )
        .await
        .unwrap();
        session.set_authenticated(false);

        for _ in 0..5 {
            assert!(login_admin(&pool, &session, "ramos", "wrong-pass", now)
                .await
                .is_err());
        }
        // Correct password is refused while locked
        let err = login_admin(&pool, &session, "ramos", "StationPass#55", now)
            .await
            .unwrap_err();
        assert!(err.contains("Too many failed attempts"));
        // Recovery key path is locked too
        assert!(reset_password_with_recovery_key(
            &pool,
            &session,
            &reg.recovery_key,
            "BrandNewPass#1",
            now,
        )
        .await
        .unwrap_err()
        .contains("Too many failed attempts"));
        assert!(!session.is_authenticated());
        // Lock expires after 15 minutes
        assert!(login_admin(
            &pool,
            &session,
            "ramos",
            "StationPass#55",
            now + Duration::minutes(16)
        )
        .await
        .is_ok());
    }

    #[tokio::test]
    async fn test_reset_code_request_cooldown_and_hourly_cap() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let now = Utc::now();
        assert!(enforce_reset_request_limits(&pool, now).await.is_ok());

        create_reset_challenge_internal(&pool, "EMAIL", now)
            .await
            .unwrap();
        assert!(enforce_reset_request_limits(&pool, now + Duration::seconds(30))
            .await
            .is_err());
        assert!(enforce_reset_request_limits(&pool, now + Duration::seconds(61))
            .await
            .is_ok());

        for i in 1..5 {
            create_reset_challenge_internal(&pool, "EMAIL", now + Duration::minutes(i * 2))
                .await
                .unwrap();
        }
        // 5 requests inside the hour -> capped even after the 60s cooldown
        assert!(enforce_reset_request_limits(&pool, now + Duration::minutes(15))
            .await
            .is_err());
        assert!(enforce_reset_request_limits(&pool, now + Duration::minutes(75))
            .await
            .is_ok());
    }
}
