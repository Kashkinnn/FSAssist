use crate::countdown::{calculate_countdown_badge, compute_expiration_date, ExpiryBucket};
use chrono::{NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientRecord {
    pub id: i64,
    pub record_number: String,
    pub id_number: String,
    pub business_name: String,
    pub owner_name: String,
    pub mobile_number: String,
    pub address: String,
    pub occupancy_type: String,
    pub certificate_type: String,
    pub io_date_issued: Option<String>,
    pub notice_of_fsi: String,
    pub inspection_team: String,
    pub fsic_number: String,
    pub fsic_date_issued: Option<String>,
    pub expiration_date: Option<String>,
    pub reminder_status: String,
    pub last_reminded_at: Option<String>,
    pub notes: String,
    pub days_left: Option<i64>,
    pub countdown_badge: String,
    pub expiry_bucket: ExpiryBucket,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, FromRow)]
struct RawClientRow {
    id: i64,
    record_number: String,
    id_number: String,
    business_name: String,
    owner_name: String,
    mobile_number: String,
    address: String,
    occupancy_type: String,
    certificate_type: String,
    io_date_issued: Option<String>,
    notice_of_fsi: String,
    inspection_team: String,
    fsic_number: String,
    fsic_date_issued: Option<String>,
    expiration_date: Option<String>,
    reminder_status: String,
    last_reminded_at: Option<String>,
    notes: String,
    created_at: String,
    updated_at: String,
}

impl RawClientRow {
    fn into_record(self, today: NaiveDate) -> ClientRecord {
        let info = calculate_countdown_badge(self.expiration_date.as_deref(), today);
        ClientRecord {
            id: self.id,
            record_number: self.record_number,
            id_number: self.id_number,
            business_name: self.business_name,
            owner_name: self.owner_name,
            mobile_number: self.mobile_number,
            address: self.address,
            occupancy_type: self.occupancy_type,
            certificate_type: self.certificate_type,
            io_date_issued: self.io_date_issued,
            notice_of_fsi: self.notice_of_fsi,
            inspection_team: self.inspection_team,
            fsic_number: self.fsic_number,
            fsic_date_issued: self.fsic_date_issued,
            expiration_date: self.expiration_date,
            reminder_status: self.reminder_status,
            last_reminded_at: self.last_reminded_at,
            notes: self.notes,
            days_left: info.days_left,
            countdown_badge: info.badge_text,
            expiry_bucket: info.bucket,
            created_at: self.created_at,
            updated_at: self.updated_at,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientInput {
    pub record_number: String,
    pub id_number: String,
    pub business_name: String,
    pub owner_name: String,
    pub mobile_number: String,
    #[serde(default)]
    pub address: String,
    #[serde(default = "default_occupancy_type")]
    pub occupancy_type: String,
    #[serde(default = "default_certificate_type")]
    pub certificate_type: String,
    pub io_date_issued: Option<String>,
    pub notice_of_fsi: String,
    pub inspection_team: String,
    pub fsic_number: String,
    pub fsic_date_issued: Option<String>,
    pub expiration_date: Option<String>,
    pub notes: String,
}

fn default_occupancy_type() -> String {
    "Business".to_string()
}

fn default_certificate_type() -> String {
    "FSIC_BUSINESS".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenewClientInput {
    pub io_date_issued: String,
    pub notice_of_fsi: String,
    pub inspection_team: String,
    pub fsic_number: String,
    pub fsic_date_issued: String,
    pub expiration_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct RenewalHistoryEntry {
    pub id: i64,
    pub client_id: i64,
    pub io_date_issued: Option<String>,
    pub notice_of_fsi: String,
    pub inspection_team: String,
    pub fsic_number: String,
    pub fsic_date_issued: Option<String>,
    pub expiration_date: Option<String>,
    pub archived_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ClientFilter {
    pub search: Option<String>,
    pub bucket: Option<String>,
    pub certificate_type: Option<String>,
}

fn resolve_expiration_date(
    fsic_date_issued: Option<&str>,
    expiration_date: Option<&str>,
) -> Option<String> {
    if let Some(exp) = expiration_date.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(exp.to_string());
    }
    compute_expiration_date(fsic_date_issued)
}

pub async fn get_client_by_id(
    pool: &SqlitePool,
    id: i64,
    today: NaiveDate,
) -> Result<ClientRecord, String> {
    let row: RawClientRow = sqlx::query_as(
        "SELECT id, record_number, id_number, business_name, owner_name, mobile_number,
                address, occupancy_type, certificate_type,
                io_date_issued, notice_of_fsi, inspection_team, fsic_number, fsic_date_issued,
                expiration_date, reminder_status, last_reminded_at, notes, created_at, updated_at
         FROM clients WHERE id = ?",
    )
    .bind(id)
    .fetch_one(pool)
    .await
    .map_err(|e| format!("Client not found ({id}): {e}"))?;
    Ok(row.into_record(today))
}

pub async fn create_client(
    pool: &SqlitePool,
    input: ClientInput,
    today: NaiveDate,
) -> Result<ClientRecord, String> {
    let now = Utc::now().to_rfc3339();
    let exp = resolve_expiration_date(
        input.fsic_date_issued.as_deref(),
        input.expiration_date.as_deref(),
    );
    let io_date = input
        .io_date_issued
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let fsic_date = input
        .fsic_date_issued
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let occ_type = if input.occupancy_type.trim().is_empty() {
        "Business"
    } else {
        input.occupancy_type.trim()
    };
    let cert_type = if input.certificate_type.trim().is_empty() {
        "FSIC_BUSINESS"
    } else {
        input.certificate_type.trim()
    };

    let res = sqlx::query(
        "INSERT INTO clients (
            record_number, id_number, business_name, owner_name, mobile_number,
            address, occupancy_type, certificate_type,
            io_date_issued, notice_of_fsi, inspection_team, fsic_number, fsic_date_issued,
            expiration_date, reminder_status, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)",
    )
    .bind(input.record_number.trim())
    .bind(input.id_number.trim())
    .bind(input.business_name.trim())
    .bind(input.owner_name.trim())
    .bind(input.mobile_number.trim())
    .bind(input.address.trim())
    .bind(occ_type)
    .bind(cert_type)
    .bind(io_date)
    .bind(input.notice_of_fsi.trim())
    .bind(input.inspection_team.trim())
    .bind(input.fsic_number.trim())
    .bind(fsic_date)
    .bind(exp)
    .bind(input.notes.trim())
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to create client: {e}"))?;

    get_client_by_id(pool, res.last_insert_rowid(), today).await
}

pub async fn update_client(
    pool: &SqlitePool,
    id: i64,
    input: ClientInput,
    today: NaiveDate,
) -> Result<ClientRecord, String> {
    let now = Utc::now().to_rfc3339();
    let exp = resolve_expiration_date(
        input.fsic_date_issued.as_deref(),
        input.expiration_date.as_deref(),
    );
    let io_date = input
        .io_date_issued
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let fsic_date = input
        .fsic_date_issued
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let occ_type = if input.occupancy_type.trim().is_empty() {
        "Business"
    } else {
        input.occupancy_type.trim()
    };
    let cert_type = if input.certificate_type.trim().is_empty() {
        "FSIC_BUSINESS"
    } else {
        input.certificate_type.trim()
    };

    sqlx::query(
        "UPDATE clients SET
            record_number = ?, id_number = ?, business_name = ?, owner_name = ?, mobile_number = ?,
            address = ?, occupancy_type = ?, certificate_type = ?,
            io_date_issued = ?, notice_of_fsi = ?, inspection_team = ?, fsic_number = ?,
            fsic_date_issued = ?, expiration_date = ?, notes = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(input.record_number.trim())
    .bind(input.id_number.trim())
    .bind(input.business_name.trim())
    .bind(input.owner_name.trim())
    .bind(input.mobile_number.trim())
    .bind(input.address.trim())
    .bind(occ_type)
    .bind(cert_type)
    .bind(io_date)
    .bind(input.notice_of_fsi.trim())
    .bind(input.inspection_team.trim())
    .bind(input.fsic_number.trim())
    .bind(fsic_date)
    .bind(exp)
    .bind(input.notes.trim())
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to update client: {e}"))?;

    get_client_by_id(pool, id, today).await
}

pub async fn delete_client(pool: &SqlitePool, id: i64) -> Result<(), String> {
    sqlx::query("DELETE FROM clients WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to delete client: {e}"))?;
    Ok(())
}

pub async fn list_clients(
    pool: &SqlitePool,
    filter: ClientFilter,
    today: NaiveDate,
) -> Result<Vec<ClientRecord>, String> {
    let rows: Vec<RawClientRow> = sqlx::query_as(
        "SELECT id, record_number, id_number, business_name, owner_name, mobile_number,
                address, occupancy_type, certificate_type,
                io_date_issued, notice_of_fsi, inspection_team, fsic_number, fsic_date_issued,
                expiration_date, reminder_status, last_reminded_at, notes, created_at, updated_at
         FROM clients
         ORDER BY CASE WHEN expiration_date IS NULL OR expiration_date = '' THEN 1 ELSE 0 END,
                  expiration_date ASC, id DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Failed to query clients: {e}"))?;

    let needle = filter
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let bucket_filter = filter
        .bucket
        .as_deref()
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty() && s != "ALL");

    let cert_filter = filter
        .certificate_type
        .as_deref()
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty() && s != "ALL");

    let mut records = Vec::with_capacity(rows.len());
    for row in rows {
        let rec = row.into_record(today);
        if let Some(ref ct) = cert_filter {
            if !rec.certificate_type.eq_ignore_ascii_case(ct) {
                continue;
            }
        }
        if let Some(ref q) = needle {
            let matches = rec.record_number.to_lowercase().contains(q)
                || rec.id_number.to_lowercase().contains(q)
                || rec.business_name.to_lowercase().contains(q)
                || rec.owner_name.to_lowercase().contains(q)
                || rec.fsic_number.to_lowercase().contains(q)
                || rec.inspection_team.to_lowercase().contains(q)
                || rec.notice_of_fsi.to_lowercase().contains(q)
                || rec.mobile_number.to_lowercase().contains(q)
                || rec.address.to_lowercase().contains(q)
                || rec.occupancy_type.to_lowercase().contains(q);
            if !matches {
                continue;
            }
        }
        if let Some(ref b) = bucket_filter {
            let bucket_matches = match b.as_str() {
                "EXPIRING_30D" | "EXPIRINGSOON30D" => {
                    rec.expiry_bucket == ExpiryBucket::ExpiringSoon30d
                }
                "OVERDUE" => rec.expiry_bucket == ExpiryBucket::Overdue,
                "VALID" => rec.expiry_bucket == ExpiryBucket::Valid,
                "PENDING_FSIC" | "PENDINGFSIC" => rec.expiry_bucket == ExpiryBucket::PendingFsic,
                _ => true,
            };
            if !bucket_matches {
                continue;
            }
        }
        records.push(rec);
    }
    Ok(records)
}

pub async fn renew_client(
    pool: &SqlitePool,
    id: i64,
    input: RenewClientInput,
    today: NaiveDate,
) -> Result<ClientRecord, String> {
    let existing = get_client_by_id(pool, id, today).await?;
    let now = Utc::now().to_rfc3339();
    let new_exp = resolve_expiration_date(
        Some(input.fsic_date_issued.as_str()),
        input.expiration_date.as_deref(),
    );

    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to start renewal transaction: {e}"))?;

    sqlx::query(
        "INSERT INTO renewal_history (
            client_id, io_date_issued, notice_of_fsi, inspection_team,
            fsic_number, fsic_date_issued, expiration_date, archived_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(existing.id)
    .bind(existing.io_date_issued)
    .bind(existing.notice_of_fsi)
    .bind(existing.inspection_team)
    .bind(existing.fsic_number)
    .bind(existing.fsic_date_issued)
    .bind(existing.expiration_date)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to archive renewal history: {e}"))?;

    sqlx::query(
        "UPDATE clients SET
            io_date_issued = ?, notice_of_fsi = ?, inspection_team = ?,
            fsic_number = ?, fsic_date_issued = ?, expiration_date = ?,
            reminder_status = 'PENDING', updated_at = ?
         WHERE id = ?",
    )
    .bind(input.io_date_issued.trim())
    .bind(input.notice_of_fsi.trim())
    .bind(input.inspection_team.trim())
    .bind(input.fsic_number.trim())
    .bind(input.fsic_date_issued.trim())
    .bind(new_exp)
    .bind(&now)
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to update renewed client: {e}"))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit renewal transaction: {e}"))?;

    get_client_by_id(pool, id, today).await
}

pub async fn get_renewal_history(
    pool: &SqlitePool,
    client_id: i64,
) -> Result<Vec<RenewalHistoryEntry>, String> {
    sqlx::query_as(
        "SELECT id, client_id, io_date_issued, notice_of_fsi, inspection_team,
                fsic_number, fsic_date_issued, expiration_date, archived_at
         FROM renewal_history
         WHERE client_id = ?
         ORDER BY archived_at DESC, id DESC",
    )
    .bind(client_id)
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Failed to fetch renewal history: {e}"))
}

pub async fn seed_demo_clients(pool: &SqlitePool, today: NaiveDate) -> Result<usize, String> {
    let demo_rows = vec![
        ClientInput {
            record_number: "#041".into(),
            id_number: "ID-2025-881".into(),
            business_name: "Metro Hardware Corp.".into(),
            owner_name: "Roberto Lim".into(),
            mobile_number: "09185550199".into(),
            address: "142 Rizal Ave., Brgy. Poblacion".into(),
            occupancy_type: "Mercantile".into(),
            certificate_type: "FSIC_BUSINESS".into(),
            io_date_issued: Some("2025-12-08".into()),
            notice_of_fsi: "Comply-FSI".into(),
            inspection_team: "FO2 Dizon / FO1 Ramos".into(),
            fsic_number: "FSIC-25-0218".into(),
            fsic_date_issued: Some("2025-12-12".into()),
            expiration_date: None,
            notes: "Main hardware warehouse on Rizal Ave. Secondary exit signage verified.".into(),
        },
        ClientInput {
            record_number: "#042".into(),
            id_number: "ID-2025-845".into(),
            business_name: "Golden Bakehouse & Cafe".into(),
            owner_name: "Maria Santos".into(),
            mobile_number: "09175550142".into(),
            address: "88 Mabini St., Commercial District".into(),
            occupancy_type: "Mercantile".into(),
            certificate_type: "FSIC_BUSINESS".into(),
            io_date_issued: Some("2025-11-25".into()),
            notice_of_fsi: "Passed".into(),
            inspection_team: "SFO1 Bautista".into(),
            fsic_number: "FSIC-25-0192".into(),
            fsic_date_issued: Some("2025-11-30".into()),
            expiration_date: None,
            notes: "2nd floor commercial kitchen. LPG shutoff valve inspected.".into(),
        },
        ClientInput {
            record_number: "#043".into(),
            id_number: "ID-2025-902".into(),
            business_name: "St. Jude Community Pharmacy".into(),
            owner_name: "Angela Cruz".into(),
            mobile_number: "09985550110".into(),
            address: "19 Bonifacio Blvd., Centro".into(),
            occupancy_type: "Business".into(),
            certificate_type: "FSIC_BUSINESS".into(),
            io_date_issued: Some("2025-12-20".into()),
            notice_of_fsi: "Passed".into(),
            inspection_team: "FO3 Mendoza / FO1 Aquino".into(),
            fsic_number: "FSIC-25-0244".into(),
            fsic_date_issued: Some("2025-12-24".into()),
            expiration_date: None,
            notes: "Entered 1-month renewal window.".into(),
        },
        ClientInput {
            record_number: "#044".into(),
            id_number: "ID-2025-712".into(),
            business_name: "Red Dragon Auto Supply".into(),
            owner_name: "Carlos Tan".into(),
            mobile_number: "09195550331".into(),
            address: "305 National Highway, Zone 4".into(),
            occupancy_type: "Storage".into(),
            certificate_type: "FSIC_OCCUPANCY".into(),
            io_date_issued: Some("2025-11-10".into()),
            notice_of_fsi: "Notice to Comply".into(),
            inspection_team: "FO2 Dizon".into(),
            fsic_number: "FSIC-25-0155".into(),
            fsic_date_issued: Some("2025-11-15".into()),
            expiration_date: None,
            notes: "Overdue occupancy renewal inspection.".into(),
        },
        ClientInput {
            record_number: "#045".into(),
            id_number: "ID-2026-104".into(),
            business_name: "Sunrise Cold Storage Inc.".into(),
            owner_name: "Elena Gomez".into(),
            mobile_number: "09175550821".into(),
            address: "Lot 14 Industrial Park Rd.".into(),
            occupancy_type: "Storage".into(),
            certificate_type: "FSEC".into(),
            io_date_issued: Some("2026-04-11".into()),
            notice_of_fsi: "Passed".into(),
            inspection_team: "SFO1 Bautista".into(),
            fsic_number: "FSEC-26-0089".into(),
            fsic_date_issued: Some("2026-04-15".into()),
            expiration_date: None,
            notes: "Building plan evaluation and FSEC clearance.".into(),
        },
    ];

    let mut count = 0;
    for item in demo_rows {
        create_client(pool, item, today).await?;
        count += 1;
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_client_crud_and_atomic_renewal_history_reset() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();

        let created = create_client(
            &pool,
            ClientInput {
                record_number: "#041".into(),
                id_number: "ID-2025-881".into(),
                business_name: "Metro Hardware Corp.".into(),
                owner_name: "Roberto Lim".into(),
                mobile_number: "09185550199".into(),
                address: "142 Rizal Ave.".into(),
                occupancy_type: "Mercantile".into(),
                certificate_type: "FSIC_BUSINESS".into(),
                io_date_issued: Some("2025-12-08".into()),
                notice_of_fsi: "Compliant".into(),
                inspection_team: "FO2 Dizon".into(),
                fsic_number: "FSIC-25-0218".into(),
                fsic_date_issued: Some("2025-12-12".into()),
                expiration_date: None,
                notes: "Checked".into(),
            },
            today,
        )
        .await
        .unwrap();

        assert_eq!(created.expiration_date.as_deref(), Some("2026-12-12"));
        assert_eq!(created.expiry_bucket, ExpiryBucket::ExpiringSoon30d);

        sqlx::query("UPDATE clients SET reminder_status = 'SENT_30D' WHERE id = ?")
            .bind(created.id)
            .execute(&pool)
            .await
            .unwrap();

        let renewed = renew_client(
            &pool,
            created.id,
            RenewClientInput {
                io_date_issued: "2026-12-01".into(),
                notice_of_fsi: "Compliant".into(),
                inspection_team: "SFO1 Bautista".into(),
                fsic_number: "FSIC-26-0901".into(),
                fsic_date_issued: "2026-12-12".into(),
                expiration_date: None,
            },
            today,
        )
        .await
        .unwrap();

        assert_eq!(renewed.fsic_number, "FSIC-26-0901");
        assert_eq!(renewed.expiration_date.as_deref(), Some("2027-12-12"));
        assert_eq!(renewed.reminder_status, "PENDING");

        let history = get_renewal_history(&pool, created.id).await.unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].fsic_number, "FSIC-25-0218");
    }
}
