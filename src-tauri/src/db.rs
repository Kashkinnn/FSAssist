use serde::{Deserialize, Serialize};
use sqlx::{sqlite::SqliteConnectOptions, FromRow, SqlitePool};
use std::path::Path;
use std::str::FromStr;

const MIGRATION_0001: &str = include_str!("../migrations/0001_init.sql");
const MIGRATION_0002: &str = include_str!("../migrations/0002_auth_and_smtp.sql");

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct AuditLogEntry {
    pub id: i64,
    pub action_type: String,
    pub entity_type: String,
    pub entity_label: String,
    pub details: String,
    pub created_at: String,
}

pub async fn init_db(db_path: &Path) -> Result<SqlitePool, sqlx::Error> {
    if let Some(parent) = db_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let url = format!("sqlite://{}", db_path.display());
    let opts = SqliteConnectOptions::from_str(&url)?
        .create_if_missing(true)
        .foreign_keys(true);
    let pool = SqlitePool::connect_with(opts).await?;
    sqlx::raw_sql(MIGRATION_0001).execute(&pool).await?;
    sqlx::raw_sql(MIGRATION_0002).execute(&pool).await?;
    Ok(pool)
}

pub async fn init_memory_db() -> Result<SqlitePool, sqlx::Error> {
    let opts = SqliteConnectOptions::from_str("sqlite::memory:")?
        .create_if_missing(true)
        .foreign_keys(true);
    let pool = SqlitePool::connect_with(opts).await?;
    sqlx::raw_sql(MIGRATION_0001).execute(&pool).await?;
    sqlx::raw_sql(MIGRATION_0002).execute(&pool).await?;
    Ok(pool)
}

pub async fn get_app_state(pool: &SqlitePool, key: &str) -> Result<Option<String>, sqlx::Error> {
    let row: Option<(String,)> = sqlx::query_as("SELECT value FROM app_state WHERE key = ?")
        .bind(key)
        .fetch_optional(pool)
        .await?;
    Ok(row.map(|r| r.0))
}

pub async fn set_app_state(
    pool: &SqlitePool,
    key: &str,
    value: &str,
    now_iso: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(key)
    .bind(value)
    .bind(now_iso)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn append_audit_log(
    pool: &SqlitePool,
    action_type: &str,
    entity_type: &str,
    entity_label: &str,
    details: &str,
    now_iso: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_logs (action_type, entity_type, entity_label, details, created_at)
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(action_type)
    .bind(entity_type)
    .bind(entity_label)
    .bind(details)
    .bind(now_iso)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to append audit log: {e}"))?;
    Ok(())
}

pub async fn list_audit_logs(pool: &SqlitePool) -> Result<Vec<AuditLogEntry>, String> {
    sqlx::query_as(
        "SELECT id, action_type, entity_type, entity_label, details, created_at
         FROM audit_logs
         ORDER BY created_at DESC, id DESC
         LIMIT 500",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Failed to fetch audit logs: {e}"))
}
