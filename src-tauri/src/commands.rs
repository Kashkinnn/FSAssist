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
    ColumnMapping, DuplicateStrategy, ImportPreview, ImportSummary,
};
use crate::license::{
    activate_license_key, activate_one_time_free_trial, get_subscription_status,
    require_pro_license, SubscriptionStatus,
};
use crate::sms::{
    dispatch_due_batch_sms, dispatch_single_sms, get_due_30d_clients, get_sms_config,
    list_sms_logs, save_sms_config, BatchSmsResult, SmsConfig, SmsLogEntry,
};
use chrono::{Local, Utc};
use sqlx::SqlitePool;
use std::path::PathBuf;
use tauri::State;

pub struct AppDb(pub SqlitePool);

#[tauri::command]
pub async fn cmd_list_clients(
    state: State<'_, AppDb>,
    filter: Option<ClientFilter>,
) -> Result<Vec<ClientRecord>, String> {
    let today = Local::now().date_naive();
    list_clients(&state.0, filter.unwrap_or_default(), today).await
}

#[tauri::command]
pub async fn cmd_create_client(
    state: State<'_, AppDb>,
    input: ClientInput,
) -> Result<ClientRecord, String> {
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
            created.certificate_type, created.record_number, created.id_number, created.occupancy_type
        ),
        &Utc::now().to_rfc3339(),
    )
    .await;
    Ok(created)
}

#[tauri::command]
pub async fn cmd_update_client(
    state: State<'_, AppDb>,
    id: i64,
    input: ClientInput,
) -> Result<ClientRecord, String> {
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
pub async fn cmd_delete_client(state: State<'_, AppDb>, id: i64) -> Result<(), String> {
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
    id: i64,
    input: RenewClientInput,
) -> Result<ClientRecord, String> {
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
    client_id: i64,
) -> Result<Vec<RenewalHistoryEntry>, String> {
    get_renewal_history(&state.0, client_id).await
}

#[tauri::command]
pub async fn cmd_seed_demo_clients(state: State<'_, AppDb>) -> Result<usize, String> {
    let today = Local::now().date_naive();
    seed_demo_clients(&state.0, today).await
}

fn resolve_path_or_inline_csv(path_or_content: &str) -> Result<PathBuf, String> {
    let candidate = PathBuf::from(path_or_content);
    if !path_or_content.contains('\n') && candidate.exists() {
        return Ok(candidate);
    }
    let tmp = std::env::temp_dir().join("fsassist_inline_import.csv");
    std::fs::write(&tmp, path_or_content)
        .map_err(|e| format!("Failed to buffer inline spreadsheet content: {e}"))?;
    Ok(tmp)
}

#[tauri::command]
pub async fn cmd_preview_spreadsheet(path: String) -> Result<ImportPreview, String> {
    let resolved = resolve_path_or_inline_csv(&path)?;
    preview_spreadsheet(&resolved)
}

#[tauri::command]
pub async fn cmd_import_spreadsheet(
    state: State<'_, AppDb>,
    path: String,
    mapping: ColumnMapping,
    strategy: DuplicateStrategy,
) -> Result<ImportSummary, String> {
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    let resolved = resolve_path_or_inline_csv(&path)?;
    import_spreadsheet(&state.0, &resolved, mapping, strategy, today).await
}

#[tauri::command]
pub async fn cmd_export_csv(
    state: State<'_, AppDb>,
    path: String,
    filter: Option<ClientFilter>,
) -> Result<usize, String> {
    let today = Local::now().date_naive();
    let records = list_clients(&state.0, filter.unwrap_or_default(), today).await?;
    export_clients_csv(&records, &PathBuf::from(path))
}

#[tauri::command]
pub async fn cmd_export_xlsx(
    state: State<'_, AppDb>,
    path: String,
    filter: Option<ClientFilter>,
) -> Result<usize, String> {
    let today = Local::now().date_naive();
    let records = list_clients(&state.0, filter.unwrap_or_default(), today).await?;
    export_clients_xlsx(&records, &PathBuf::from(path))
}

#[tauri::command]
pub async fn cmd_get_sms_config(state: State<'_, AppDb>) -> Result<SmsConfig, String> {
    get_sms_config(&state.0).await
}

#[tauri::command]
pub async fn cmd_save_sms_config(
    state: State<'_, AppDb>,
    config: SmsConfig,
) -> Result<SmsConfig, String> {
    save_sms_config(&state.0, &config).await
}

#[tauri::command]
pub async fn cmd_get_due_30d_clients(state: State<'_, AppDb>) -> Result<Vec<ClientRecord>, String> {
    let today = Local::now().date_naive();
    get_due_30d_clients(&state.0, today).await
}

#[tauri::command]
pub async fn cmd_send_single_sms(
    state: State<'_, AppDb>,
    client_id: i64,
    custom_message: Option<String>,
) -> Result<SmsLogEntry, String> {
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    dispatch_single_sms(&state.0, client_id, custom_message, "MANUAL", today).await
}

#[tauri::command]
pub async fn cmd_send_batch_sms(
    state: State<'_, AppDb>,
    client_ids: Option<Vec<i64>>,
) -> Result<BatchSmsResult, String> {
    require_pro_license(&state.0, Utc::now()).await?;
    let today = Local::now().date_naive();
    dispatch_due_batch_sms(&state.0, client_ids, today).await
}

#[tauri::command]
pub async fn cmd_list_sms_logs(state: State<'_, AppDb>) -> Result<Vec<SmsLogEntry>, String> {
    list_sms_logs(&state.0).await
}

#[tauri::command]
pub async fn cmd_get_subscription_status(
    state: State<'_, AppDb>,
) -> Result<SubscriptionStatus, String> {
    get_subscription_status(&state.0, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_activate_license_key(
    state: State<'_, AppDb>,
    license_key: String,
) -> Result<SubscriptionStatus, String> {
    activate_license_key(&state.0, &license_key, Utc::now()).await
}

#[tauri::command]
pub async fn cmd_activate_demo_pro_license(
    state: State<'_, AppDb>,
    station_name: Option<String>,
) -> Result<SubscriptionStatus, String> {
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
pub async fn cmd_list_audit_logs(state: State<'_, AppDb>) -> Result<Vec<AuditLogEntry>, String> {
    list_audit_logs(&state.0).await
}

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
    location: String,
) -> Result<String, String> {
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
