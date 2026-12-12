use crate::clients::{get_client_by_id, list_clients, ClientFilter, ClientRecord};
use crate::countdown::ExpiryBucket;
use crate::db::{get_app_state, set_app_state};
use chrono::{NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use std::io::Write;
use std::process::Command;
use std::time::Duration;

pub const DEFAULT_SMS_TEMPLATE: &str = "BFP REMINDER: Good day {owner_name}, your Fire Safety Inspection Certificate ({fsic_number}) for {business_name} will expire on {expiration_date} ({countdown}). Please visit the Fire Station to process your renewal. Thank you.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SmsTransportMode {
    Simulator,
    AndroidHttpBridge,
    AndroidAdb,
    GsmSerial,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmsConfig {
    pub mode: SmsTransportMode,
    pub auto_send_enabled: bool,
    pub template: String,
    pub android_bridge_url: String,
    pub android_bridge_token: String,
    pub gsm_port: String,
    pub gsm_baud: u32,
    pub throttle_ms: u64,
}

impl Default for SmsConfig {
    fn default() -> Self {
        Self {
            mode: SmsTransportMode::Simulator,
            auto_send_enabled: false,
            template: DEFAULT_SMS_TEMPLATE.to_string(),
            android_bridge_url: "http://192.168.1.50:8082/message".to_string(),
            android_bridge_token: String::new(),
            gsm_port: "/dev/ttyUSB0".to_string(),
            gsm_baud: 115200,
            throttle_ms: 5000,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct SmsLogEntry {
    pub id: i64,
    pub client_id: i64,
    pub recipient_number: String,
    pub message_body: String,
    pub trigger_type: String,
    pub transport_used: String,
    pub status: String,
    pub error_message: String,
    pub sent_at: String,
    pub cycle_expiration_date: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BatchSmsResult {
    pub total_queued: usize,
    pub sent_count: usize,
    pub skipped_already_sent: usize,
    pub failed_count: usize,
    pub logs: Vec<SmsLogEntry>,
}

pub fn render_sms_template(template: &str, client: &ClientRecord) -> String {
    template
        .replace("{owner_name}", &client.owner_name)
        .replace("{business_name}", &client.business_name)
        .replace(
            "{fsic_number}",
            if client.fsic_number.is_empty() {
                "N/A"
            } else {
                &client.fsic_number
            },
        )
        .replace(
            "{expiration_date}",
            client.expiration_date.as_deref().unwrap_or("N/A"),
        )
        .replace("{countdown}", &client.countdown_badge)
        .replace("{id_number}", &client.id_number)
}

pub fn normalize_ph_mobile(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    if cleaned.starts_with("09") && cleaned.len() == 11 {
        return Ok(cleaned);
    }
    if cleaned.starts_with("+639") && cleaned.len() == 13 {
        return Ok(cleaned);
    }
    if cleaned.starts_with("639") && cleaned.len() == 12 {
        return Ok(format!("+{cleaned}"));
    }
    Err(format!("Invalid or empty mobile number: '{raw}'"))
}

pub async fn get_sms_config(pool: &SqlitePool) -> Result<SmsConfig, String> {
    if let Some(json_str) = get_app_state(pool, "sms_config")
        .await
        .map_err(|e| e.to_string())?
    {
        if let Ok(cfg) = serde_json::from_str::<SmsConfig>(&json_str) {
            return Ok(cfg);
        }
    }
    Ok(SmsConfig::default())
}

pub async fn save_sms_config(pool: &SqlitePool, cfg: &SmsConfig) -> Result<SmsConfig, String> {
    let json_str = serde_json::to_string(cfg).map_err(|e| e.to_string())?;
    let now = Utc::now().to_rfc3339();
    set_app_state(pool, "sms_config", &json_str, &now)
        .await
        .map_err(|e| e.to_string())?;
    Ok(cfg.clone())
}

async fn has_already_sent_for_cycle(
    pool: &SqlitePool,
    client_id: i64,
    cycle_expiration_date: &str,
) -> Result<bool, String> {
    let row: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM sms_logs
         WHERE client_id = ? AND cycle_expiration_date = ? AND status = 'SENT'
         LIMIT 1",
    )
    .bind(client_id)
    .bind(cycle_expiration_date)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(row.is_some())
}

pub async fn get_due_30d_clients(
    pool: &SqlitePool,
    today: NaiveDate,
) -> Result<Vec<ClientRecord>, String> {
    let expiring = list_clients(
        pool,
        ClientFilter {
            search: None,
            bucket: Some("EXPIRING_30D".to_string()),
            certificate_type: None,
        },
        today,
    )
    .await?;

    let mut due = Vec::new();
    for client in expiring {
        let cycle_exp = client.expiration_date.clone().unwrap_or_default();
        if client.reminder_status == "SENT_30D"
            || has_already_sent_for_cycle(pool, client.id, &cycle_exp).await?
        {
            continue;
        }
        due.push(client);
    }
    Ok(due)
}

async fn execute_transport(
    cfg: &SmsConfig,
    recipient: &str,
    message: &str,
) -> Result<(), String> {
    match cfg.mode {
        SmsTransportMode::Simulator => Ok(()),
        SmsTransportMode::AndroidHttpBridge => {
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())?;
            let mut req = client.post(&cfg.android_bridge_url).json(&serde_json::json!({
                "to": recipient,
                "phone": recipient,
                "message": message,
            }));
            if !cfg.android_bridge_token.trim().is_empty() {
                req = req.header("Authorization", cfg.android_bridge_token.trim());
            }
            let resp = req
                .send()
                .await
                .map_err(|e| format!("Android HTTP Bridge error: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Android HTTP Bridge returned HTTP {}",
                    resp.status()
                ));
            }
            Ok(())
        }
        SmsTransportMode::AndroidAdb => {
            let out = Command::new("adb")
                .args([
                    "shell",
                    "am",
                    "start",
                    "-a",
                    "android.intent.action.SENDTO",
                    "-d",
                    &format!("sms:{recipient}"),
                    "--es",
                    "sms_body",
                    message,
                    "--ez",
                    "exit_on_sent",
                    "true",
                ])
                .output()
                .map_err(|e| format!("Failed to invoke adb: {e}"))?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
            }
            Ok(())
        }
        SmsTransportMode::GsmSerial => {
            let mut port = serialport::new(&cfg.gsm_port, cfg.gsm_baud)
                .timeout(Duration::from_secs(5))
                .open()
                .map_err(|e| format!("Failed to open GSM serial port {}: {e}", cfg.gsm_port))?;
            port.write_all(b"AT+CMGF=1\r")
                .map_err(|e| format!("GSM write error: {e}"))?;
            std::thread::sleep(Duration::from_millis(200));
            let cmd = format!("AT+CMGS=\"{recipient}\"\r");
            port.write_all(cmd.as_bytes())
                .map_err(|e| format!("GSM CMGS error: {e}"))?;
            std::thread::sleep(Duration::from_millis(200));
            let mut body = message.as_bytes().to_vec();
            body.push(0x1A); // Ctrl+Z
            port.write_all(&body)
                .map_err(|e| format!("GSM payload error: {e}"))?;
            Ok(())
        }
    }
}

pub async fn send_raw_sms_via_hardware(
    pool: &SqlitePool,
    recipient_raw: &str,
    message: &str,
) -> Result<String, String> {
    let cfg = get_sms_config(pool).await?;
    if cfg.mode == SmsTransportMode::Simulator {
        return Err(
            "SMS mode is set to Simulator (no real SMS hardware connected). Connect your station Android phone or USB GSM modem, or reset using Email Code or your Emergency Recovery Key."
                .to_string(),
        );
    }
    let normalized = normalize_ph_mobile(recipient_raw)?;
    execute_transport(&cfg, &normalized, message).await?;
    Ok(normalized)
}

pub async fn dispatch_single_sms(
    pool: &SqlitePool,
    client_id: i64,
    custom_message: Option<String>,
    trigger_type: &str,
    today: NaiveDate,
) -> Result<SmsLogEntry, String> {
    let client = get_client_by_id(pool, client_id, today).await?;
    let cfg = get_sms_config(pool).await?;
    let message_body =
        custom_message.unwrap_or_else(|| render_sms_template(&cfg.template, &client));
    let cycle_exp = client.expiration_date.clone().unwrap_or_default();
    let now = Utc::now().to_rfc3339();
    let transport_label = format!("{:?}", cfg.mode).to_uppercase();

    let (status, error_message, normalized_number) = match normalize_ph_mobile(&client.mobile_number)
    {
        Ok(num) => match execute_transport(&cfg, &num, &message_body).await {
            Ok(()) => ("SENT".to_string(), String::new(), num),
            Err(err) => ("FAILED".to_string(), err, num),
        },
        Err(err) => ("FAILED".to_string(), err, client.mobile_number.clone()),
    };

    let res = sqlx::query(
        "INSERT INTO sms_logs (
            client_id, recipient_number, message_body, trigger_type,
            transport_used, status, error_message, sent_at, cycle_expiration_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(client.id)
    .bind(&normalized_number)
    .bind(&message_body)
    .bind(trigger_type)
    .bind(&transport_label)
    .bind(&status)
    .bind(&error_message)
    .bind(&now)
    .bind(&cycle_exp)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to write sms_logs: {e}"))?;

    if status == "SENT" {
        let next_rem_status = if client.expiry_bucket == ExpiryBucket::ExpiringSoon30d
            || trigger_type == "AUTO_30D"
            || trigger_type == "BATCH"
        {
            "SENT_30D"
        } else {
            "MANUAL_SENT"
        };
        sqlx::query(
            "UPDATE clients SET reminder_status = ?, last_reminded_at = ?, updated_at = ? WHERE id = ?",
        )
        .bind(next_rem_status)
        .bind(&now)
        .bind(&now)
        .bind(client.id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    }

    let entry: SmsLogEntry = sqlx::query_as(
        "SELECT id, client_id, recipient_number, message_body, trigger_type,
                transport_used, status, error_message, sent_at, cycle_expiration_date
         FROM sms_logs WHERE id = ?",
    )
    .bind(res.last_insert_rowid())
    .fetch_one(pool)
    .await
    .map_err(|e| e.to_string())?;

    Ok(entry)
}

pub async fn dispatch_due_batch_sms(
    pool: &SqlitePool,
    client_ids: Option<Vec<i64>>,
    today: NaiveDate,
) -> Result<BatchSmsResult, String> {
    let due_clients = get_due_30d_clients(pool, today).await?;
    let targets: Vec<ClientRecord> = match client_ids {
        Some(ids) => due_clients
            .into_iter()
            .filter(|c| ids.contains(&c.id))
            .collect(),
        None => due_clients,
    };

    let mut result = BatchSmsResult {
        total_queued: targets.len(),
        ..Default::default()
    };

    let cfg = get_sms_config(pool).await?;
    for (idx, client) in targets.iter().enumerate() {
        let cycle_exp = client.expiration_date.clone().unwrap_or_default();
        if has_already_sent_for_cycle(pool, client.id, &cycle_exp).await? {
            result.skipped_already_sent += 1;
            continue;
        }
        if idx > 0 && cfg.mode != SmsTransportMode::Simulator && cfg.throttle_ms > 0 {
            tokio::time::sleep(Duration::from_millis(cfg.throttle_ms)).await;
        }
        let log = dispatch_single_sms(pool, client.id, None, "AUTO_30D", today).await?;
        if log.status == "SENT" {
            result.sent_count += 1;
        } else {
            result.failed_count += 1;
        }
        result.logs.push(log);
    }

    Ok(result)
}

pub async fn list_sms_logs(pool: &SqlitePool) -> Result<Vec<SmsLogEntry>, String> {
    sqlx::query_as(
        "SELECT id, client_id, recipient_number, message_body, trigger_type,
                transport_used, status, error_message, sent_at, cycle_expiration_date
         FROM sms_logs ORDER BY sent_at DESC, id DESC LIMIT 200",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_sms_batch_dedup_and_invalid_phone_isolation() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();

        let c1 = crate::clients::create_client(
            &pool,
            crate::clients::ClientInput {
                record_number: "#01".into(),
                id_number: "ID-01".into(),
                business_name: "Alpha Bakery".into(),
                owner_name: "Maria Santos".into(),
                mobile_number: "0917-555-0142".into(),
                address: "".into(),
                occupancy_type: "Mercantile".into(),
                certificate_type: "FSIC_BUSINESS".into(),
                io_date_issued: Some("2025-12-01".into()),
                notice_of_fsi: "Compliant".into(),
                inspection_team: "Team A".into(),
                fsic_number: "FSIC-25-001".into(),
                fsic_date_issued: Some("2025-12-10".into()),
                expiration_date: None,
                notes: "".into(),
            },
            today,
        )
        .await
        .unwrap();

        let _c2 = crate::clients::create_client(
            &pool,
            crate::clients::ClientInput {
                record_number: "#02".into(),
                id_number: "ID-02".into(),
                business_name: "Beta Hardware".into(),
                owner_name: "Pedro Penduko".into(),
                mobile_number: "".into(),
                address: "".into(),
                occupancy_type: "Mercantile".into(),
                certificate_type: "FSIC_BUSINESS".into(),
                io_date_issued: Some("2025-12-01".into()),
                notice_of_fsi: "Compliant".into(),
                inspection_team: "Team A".into(),
                fsic_number: "FSIC-25-002".into(),
                fsic_date_issued: Some("2025-12-10".into()),
                expiration_date: None,
                notes: "".into(),
            },
            today,
        )
        .await
        .unwrap();

        let run1 = dispatch_due_batch_sms(&pool, None, today).await.unwrap();
        assert_eq!(run1.sent_count, 1);
        assert_eq!(run1.failed_count, 1);

        let due_after = get_due_30d_clients(&pool, today).await.unwrap();
        assert!(due_after.iter().all(|c| c.id != c1.id));
    }
}
