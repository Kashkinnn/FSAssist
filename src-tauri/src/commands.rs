use crate::auth::{
    change_admin_password, get_auth_status, get_smtp_config, login_admin, regenerate_recovery_key,
    register_admin, request_password_reset_code, reset_password_with_code,
    reset_password_with_recovery_key, save_smtp_config, send_test_smtp_email,
    update_admin_profile, AuthSession, AuthStatus, RegisterAdminInput, RegisterAdminResult,
    SmtpConfig, SmtpConfigInput, UpdateAdminProfileInput,
};
use crate::clients::{
    create_client, delete_client, get_renewal_history, list_clients, renew_client,
    seed_demo_clients, update_client, ClientFilter, ClientInput, ClientRecord, RenewClientInput,
    RenewalHistoryEntry,
};
use crate::db::{
    append_audit_log, get_app_state, list_audit_logs, set_app_state, AuditLogEntry,
};
use crate::excel::{
    export_clients_csv, export_clients_xlsx, import_spreadsheet, preview_spreadsheet,
    ColumnMapping, DuplicateStrategy, ImportPreview, ImportSummary, StationExportMeta,
};
use crate::license::{
    activate_license_key, activate_one_time_free_trial, get_subscription_status,
    require_pro_license, SubscriptionStatus,
};
use crate::sms::{
    dispatch_due_batch_sms, dispatch_single_sms, get_due_30d_clients, get_sms_config,
    list_sms_logs, save_sms_config, BatchSmsResult, SmsConfig, SmsLogEntry,
};
use crate::updater::{check_github_update, download_and_install_update, UpdateCheckResult};
use chrono::{Local, Utc};
use sqlx::SqlitePool;
use std::path::PathBuf;
use tauri::{AppHandle, State};

pub struct AppDb(pub SqlitePool);

// --- Public & Station Admin Authentication Commands ---

#[tauri::command]
pub async fn cmd_get_auth_status(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<AuthStatus, String> {
    get_auth_status(&state.0, &auth).await
}

#[tauri::command]
pub async fn cmd_register_admin(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    input: RegisterAdminInput,
) -> Result<RegisterAdminResult, String> {
    register_admin(&state.0, &auth, input, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_login_admin(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    identifier: String,
    password: String,
) -> Result<AuthStatus, String> {
    login_admin(&state.0, &auth, &identifier, &password, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_logout_admin(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<AuthStatus, String> {
    auth.set_authenticated(false);
    let _ = append_audit_log(
        &state.0,
        "AUTH_LOGOUT",
        "AUTH",
        "Station Admin",
        "Locked and signed out of FSAssist session.",
        &Utc::now().to_rfc3339(),
    )
    .await;
    get_auth_status(&state.0, &auth).await
}

#[tauri::command]
pub async fn cmd_change_admin_password(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    current_password: String,
    new_password: String,
) -> Result<(), String> {
    auth.require_authenticated()?;
    change_admin_password(&state.0, &current_password, &new_password, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_update_admin_profile(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    input: UpdateAdminProfileInput,
) -> Result<AuthStatus, String> {
    auth.require_authenticated()?;
    update_admin_profile(&state.0, &auth, input, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_regenerate_recovery_key(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    current_password: String,
) -> Result<String, String> {
    auth.require_authenticated()?;
    regenerate_recovery_key(&state.0, &current_password, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_get_smtp_config(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<SmtpConfig, String> {
    auth.require_authenticated()?;
    get_smtp_config(&state.0).await
}

#[tauri::command]
pub async fn cmd_save_smtp_config(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    input: SmtpConfigInput,
) -> Result<SmtpConfig, String> {
    auth.require_authenticated()?;
    save_smtp_config(&state.0, input, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_send_test_smtp_email(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<String, String> {
    auth.require_authenticated()?;
    send_test_smtp_email(&state.0).await
}

#[tauri::command]
pub async fn cmd_request_password_reset_code(
    state: State<'_, AppDb>,
    channel: String,
) -> Result<String, String> {
    request_password_reset_code(&state.0, &channel, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_reset_password_with_code(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    channel: String,
    code: String,
    new_password: String,
) -> Result<AuthStatus, String> {
    reset_password_with_code(&state.0, &auth, &channel, &code, &new_password, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_reset_password_with_recovery_key(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    recovery_key: String,
    new_password: String,
) -> Result<RegisterAdminResult, String> {
    reset_password_with_recovery_key(&state.0, &auth, &recovery_key, &new_password, Utc::now())
        .await
}

// --- Protected Station Workspace Commands ---

#[tauri::command]
pub async fn cmd_list_clients(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    filter: Option<ClientFilter>,
) -> Result<Vec<ClientRecord>, String> {
    auth.require_authenticated()?;
    let today = Local::now().date_naive();
    list_clients(&state.0, filter.unwrap_or_default(), today).await
}

#[tauri::command]
pub async fn cmd_create_client(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    input: ClientInput,
) -> Result<ClientRecord, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    let created = create_client(&state.0, input, today).await?;
    let _ = append_audit_log(
        &state.0,
        "CREATE_CLIENT",
        "CLIENT",
        &created.business_name,
        &format!(
            "Created {} record {} (ID: {}, Occupancy: {}).",
            created.certificate_type,
            created.record_number,
            created.id_number,
            created.occupancy_type
        ),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(created)
}

#[tauri::command]
pub async fn cmd_update_client(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    id: i64,
    input: ClientInput,
) -> Result<ClientRecord, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    let updated = update_client(&state.0, id, input, today).await?;
    let _ = append_audit_log(
        &state.0,
        "UPDATE_CLIENT",
        "CLIENT",
        &updated.business_name,
        &format!(
            "Updated client details / remarks for {} (FSIC: {}).",
            updated.record_number, updated.fsic_number
        ),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(updated)
}

#[tauri::command]
pub async fn cmd_delete_client(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    id: i64,
) -> Result<(), String> {
    auth.require_authenticated()?;
    delete_client(&state.0, id).await?;
    let _ = append_audit_log(
        &state.0,
        "DELETE_CLIENT",
        "CLIENT",
        &format!("Client #{id}"),
        &format!("Deleted client record ID #{id}."),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(())
}

#[tauri::command]
pub async fn cmd_renew_client(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    id: i64,
    input: RenewClientInput,
) -> Result<ClientRecord, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    let renewed = renew_client(&state.0, id, input, today).await?;
    let _ = append_audit_log(
        &state.0,
        "RENEW_CLIENT",
        "CLIENT",
        &renewed.business_name,
        &format!(
            "Renewed certificate to {} (Expires: {}); previous cycle archived.",
            renewed.fsic_number,
            renewed.expiration_date.as_deref().unwrap_or("N/A")
        ),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(renewed)
}

#[tauri::command]
pub async fn cmd_get_renewal_history(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    client_id: i64,
) -> Result<Vec<RenewalHistoryEntry>, String> {
    auth.require_authenticated()?;
    get_renewal_history(&state.0, client_id).await
}

#[tauri::command]
pub async fn cmd_seed_demo_clients(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<usize, String> {
    auth.require_authenticated()?;
    let today = Local::now().date_naive();
    seed_demo_clients(&state.0, today).await
}

/// Export/save commands only write the file types the Save-As dialog offers.
fn require_extension(path: &str, allowed: &[&str]) -> Result<(), String> {
    let ext = std::path::Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();
    if allowed.iter().any(|a| *a == ext) {
        Ok(())
    } else {
        Err(format!("Unsupported file type. Allowed: {}.", allowed.join(", ")))
    }
}

fn resolve_path_or_inline_csv(path_or_content: &str) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(path_or_content);
    if !path_or_content.contains('\n') && candidate.exists() {
        return Ok(candidate);
    }
    let tmp = std::env::temp_dir().join(format!("fsassist_inline_{}.csv", uuid::Uuid::new_v4()));
    std::fs::write(&tmp, path_or_content)
        .map_err(|e| format!("Failed to buffer inline spreadsheet content: {e}"))?;
    Ok(tmp)
}

#[tauri::command]
pub async fn cmd_preview_spreadsheet(
    auth: State<'_, AuthSession>,
    path: String,
) -> Result<ImportPreview, String> {
    auth.require_authenticated()?;
    let resolved = resolve_path_or_inline_csv(&path)?;
    preview_spreadsheet(&resolved)
}

#[tauri::command]
pub async fn cmd_import_spreadsheet(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    path: String,
    mapping: ColumnMapping,
    strategy: DuplicateStrategy,
) -> Result<ImportSummary, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    let resolved = resolve_path_or_inline_csv(&path)?;
    import_spreadsheet(&state.0, &resolved, mapping, strategy, today).await
}

async fn load_station_export_meta(pool: &SqlitePool) -> StationExportMeta {
    let province = get_app_state(pool, "station_province")
        .await
        .ok()
        .flatten()
        .unwrap_or_default();
    let municipality = get_app_state(pool, "station_municipality")
        .await
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            // Fall back to empty here; caller may fill with station_location below
            String::new()
        });
    let municipality = if municipality.is_empty() {
        get_app_state(pool, "station_location")
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| "Local Fire Station".to_string())
    } else {
        municipality
    };
    StationExportMeta {
        province,
        municipality,
    }
}

#[tauri::command]
pub async fn cmd_get_station_export_meta(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<StationExportMeta, String> {
    auth.require_authenticated()?;
    Ok(load_station_export_meta(&state.0).await)
}

#[tauri::command]
pub async fn cmd_save_station_export_meta(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    meta: StationExportMeta,
) -> Result<StationExportMeta, String> {
    auth.require_authenticated()?;
    let now = Utc::now().to_rfc3339();
    let province = meta.province.trim().to_string();
    let municipality = meta.municipality.trim().to_string();
    set_app_state(&state.0, "station_province", &province, &now)
        .await
        .map_err(|e| e.to_string())?;
    set_app_state(&state.0, "station_municipality", &municipality, &now)
        .await
        .map_err(|e| e.to_string())?;
    let _ = append_audit_log(
        &state.0,
        "UPDATE_EXPORT_META",
        "SETTINGS",
        &format!("{province} / {municipality}"),
        "Updated Excel Annex A & B Province and City/Municipality.",
        &now,
    )
    .await;
    Ok(load_station_export_meta(&state.0).await)
}

#[tauri::command]
pub async fn cmd_export_csv(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    path: String,
    filter: Option<ClientFilter>,
) -> Result<usize, String> {
    auth.require_authenticated()?;
    let today = Local::now().date_naive();
    require_extension(&path, &["csv"])?;
    let records = list_clients(&state.0, filter.unwrap_or_default(), today).await?;
    let meta = load_station_export_meta(&state.0).await;
    let count = export_clients_csv(&records, &PathBuf::from(&path), &meta)?;
    let _ = append_audit_log(
        &state.0,
        "EXPORT_CSV",
        "EXPORT",
        "CSV Export",
        &format!("Exported {count} record(s) to {path}."),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(count)
}

#[tauri::command]
pub async fn cmd_export_xlsx(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    path: String,
    filter: Option<ClientFilter>,
) -> Result<usize, String> {
    auth.require_authenticated()?;
    let today = Local::now().date_naive();
    require_extension(&path, &["xlsx"])?;
    let records = list_clients(&state.0, filter.unwrap_or_default(), today).await?;
    let meta = load_station_export_meta(&state.0).await;
    let count = export_clients_xlsx(&records, &PathBuf::from(&path), &meta)?;
    let _ = append_audit_log(
        &state.0,
        "EXPORT_XLSX",
        "EXPORT",
        "Excel (.xlsx) Export",
        &format!("Exported {count} record(s) to {path}."),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(count)
}

#[tauri::command]
pub async fn cmd_get_sms_config(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<SmsConfig, String> {
    auth.require_authenticated()?;
    get_sms_config(&state.0).await
}

#[tauri::command]
pub async fn cmd_save_sms_config(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    config: SmsConfig,
) -> Result<SmsConfig, String> {
    auth.require_authenticated()?;
    save_sms_config(&state.0, &config).await
}

#[tauri::command]
pub async fn cmd_get_due_30d_clients(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<Vec<ClientRecord>, String> {
    auth.require_authenticated()?;
    let today = Local::now().date_naive();
    get_due_30d_clients(&state.0, today).await
}

#[tauri::command]
pub async fn cmd_send_single_sms(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    client_id: i64,
    custom_message: Option<String>,
) -> Result<SmsLogEntry, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    dispatch_single_sms(&state.0, client_id, custom_message, "MANUAL", today).await
}

#[tauri::command]
pub async fn cmd_send_batch_sms(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    client_ids: Option<Vec<i64>>,
) -> Result<BatchSmsResult, String> {
    auth.require_authenticated()?;
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    dispatch_due_batch_sms(&state.0, client_ids, today).await
}

#[tauri::command]
pub async fn cmd_list_sms_logs(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<Vec<SmsLogEntry>, String> {
    auth.require_authenticated()?;
    list_sms_logs(&state.0).await
}

#[tauri::command]
pub async fn cmd_get_subscription_status(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<SubscriptionStatus, String> {
    auth.require_authenticated()?;
    get_subscription_status(&state.0, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_activate_license_key(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    license_key: String,
) -> Result<SubscriptionStatus, String> {
    auth.require_authenticated()?;
    activate_license_key(&state.0, &license_key, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_activate_demo_pro_license(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    station_name: Option<String>,
) -> Result<SubscriptionStatus, String> {
    auth.require_authenticated()?;
    let status = activate_one_time_free_trial(&state.0, station_name, Utc::now()).await?;
    let _ = append_audit_log(
        &state.0,
        "ACTIVATE_TRIAL",
        "SUBSCRIPTION",
        &status.station_name,
        &format!(
            "Activated one-time 30-day free trial (Expires: {}).",
            status.expires_at.as_deref().unwrap_or("N/A")
        ),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(status)
}

#[tauri::command]
pub async fn cmd_list_audit_logs(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
) -> Result<Vec<AuditLogEntry>, String> {
    auth.require_authenticated()?;
    list_audit_logs(&state.0).await
}

// Station location is readable on the pre-login TitleBar, while modifying it requires authentication.
#[tauri::command]
pub async fn cmd_get_station_location(state: State<'_, AppDb>) -> Result<String, String> {
    let loc = get_app_state(&state.0, "station_location")
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or_else(|| "Local Fire Station".to_string());
    Ok(loc)
}

#[tauri::command]
pub async fn cmd_save_station_location(
    state: State<'_, AppDb>,
    auth: State<'_, AuthSession>,
    location: String,
) -> Result<String, String> {
    auth.require_authenticated()?;
    let cleaned = if location.trim().is_empty() {
        "Local Fire Station".to_string()
    } else {
        location.trim().to_string()
    };
    let now = Utc::now().to_rfc3339();
    set_app_state(&state.0, "station_location", &cleaned, &now)
        .await
        .map_err(|e| e.to_string())?;
    let _ = append_audit_log(
        &state.0,
        "UPDATE_STATION_LOCATION",
        "SETTINGS",
        &cleaned,
        &format!("Updated station header location to \"FSAssist - {cleaned}\"."),
        &now,
    )
    .await;
    Ok(cleaned)
}

#[tauri::command]
pub async fn cmd_check_github_update() -> Result<UpdateCheckResult, String> {
    check_github_update().await
}

#[tauri::command]
pub async fn cmd_download_and_install_update(
    app: AppHandle,
    auth: State<'_, AuthSession>,
    asset_url: String,
    asset_name: String,
    checksum_url: Option<String>,
) -> Result<String, String> {
    auth.require_authenticated()?;
    download_and_install_update(app, asset_url, asset_name, checksum_url).await
}

#[tauri::command]
pub async fn cmd_save_text_file(
    auth: State<'_, AuthSession>,
    path: String,
    content: String,
) -> Result<(), String> {
    auth.require_authenticated()?;
    require_extension(&path, &["txt"])?;
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    std::fs::write(&target, content)
        .map_err(|e| format!("Failed to save file to {path}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::require_extension;

    #[test]
    fn test_export_paths_are_limited_to_expected_extensions() {
        assert!(require_extension("C:\\Users\\a\\report.XLSX", &["xlsx"]).is_ok());
        assert!(require_extension("/tmp/out.csv", &["csv"]).is_ok());
        assert!(require_extension("C:\\Windows\\system32\\evil.dll", &["csv"]).is_err());
        assert!(require_extension("/tmp/noextension", &["txt"]).is_err());
    }
}
