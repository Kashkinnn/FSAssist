use crate::clients::{create_client, list_clients, update_client, ClientFilter, ClientInput, ClientRecord};
use calamine::{open_workbook_auto, Data, Reader};
use chrono::{Duration, NaiveDate};
use rust_xlsxwriter::{Color, Format, Workbook};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ColumnMapping {
    pub record_number: Option<usize>,
    pub id_number: Option<usize>,
    pub business_name: Option<usize>,
    pub owner_name: Option<usize>,
    pub mobile_number: Option<usize>,
    pub io_date_issued: Option<usize>,
    pub notice_of_fsi: Option<usize>,
    pub inspection_team: Option<usize>,
    pub fsic_number: Option<usize>,
    pub fsic_date_issued: Option<usize>,
    pub expiration_date: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DuplicateStrategy {
    UpdateExisting,
    SkipDuplicates,
    ImportAsNew,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportPreview {
    pub headers: Vec<String>,
    pub suggested_mapping: ColumnMapping,
    pub sample_rows: Vec<Vec<String>>,
    pub total_rows: usize,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ImportSummary {
    pub imported_new: usize,
    pub updated_existing: usize,
    pub skipped_duplicates: usize,
    pub errors: Vec<String>,
}

pub fn normalize_excel_date(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return Some(d.format("%Y-%m-%d").to_string());
    }
    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%m/%d/%Y") {
        return Some(d.format("%Y-%m-%d").to_string());
    }
    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%d/%m/%Y") {
        return Some(d.format("%Y-%m-%d").to_string());
    }

    if let Ok(serial) = trimmed.parse::<f64>() {
        if (20000.0..=80000.0).contains(&serial) {
            let epoch = NaiveDate::from_ymd_opt(1899, 12, 30)?;
            let days = serial.trunc() as i64;
            let date = epoch.checked_add_signed(Duration::days(days))?;
            return Some(date.format("%Y-%m-%d").to_string());
        }
    }

    None
}

fn suggest_column_mapping(headers: &[String]) -> ColumnMapping {
    let mut map = ColumnMapping::default();
    for (idx, h) in headers.iter().enumerate() {
        let norm: String = h
            .to_lowercase()
            .chars()
            .map(|c| if c.is_alphanumeric() { c } else { ' ' })
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");

        if map.id_number.is_none() && (norm.contains("id number") || norm == "id" || norm == "id no")
        {
            map.id_number = Some(idx);
        } else if map.fsic_number.is_none()
            && (norm.contains("fsic number") || norm.contains("fsic no") || norm == "fsic")
        {
            map.fsic_number = Some(idx);
        } else if map.fsic_date_issued.is_none() && norm.contains("fsic") && norm.contains("date") {
            map.fsic_date_issued = Some(idx);
        } else if map.io_date_issued.is_none() && norm.contains("io") && norm.contains("date") {
            map.io_date_issued = Some(idx);
        } else if map.notice_of_fsi.is_none()
            && (norm.contains("notice") || norm.contains("fsi"))
        {
            map.notice_of_fsi = Some(idx);
        } else if map.inspection_team.is_none()
            && (norm.contains("inspection team") || norm.contains("inspector") || norm == "team")
        {
            map.inspection_team = Some(idx);
        } else if map.owner_name.is_none()
            && (norm.contains("owner") || norm.contains("representative"))
        {
            map.owner_name = Some(idx);
        } else if map.business_name.is_none()
            && (norm.contains("business") || norm.contains("establishment"))
        {
            map.business_name = Some(idx);
        } else if map.mobile_number.is_none()
            && (norm.contains("mobile") || norm.contains("contact") || norm.contains("phone"))
        {
            map.mobile_number = Some(idx);
        } else if map.expiration_date.is_none()
            && (norm.contains("expiration") || norm.contains("expiry"))
        {
            map.expiration_date = Some(idx);
        } else if map.record_number.is_none()
            && (norm == "number" || norm == "no" || norm.contains("record number"))
        {
            map.record_number = Some(idx);
        }
    }
    map
}

fn read_all_rows(path: &Path) -> Result<(Vec<String>, Vec<Vec<String>>), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    if ext == "csv" {
        let mut rdr = csv::ReaderBuilder::new()
            .has_headers(true)
            .flexible(true)
            .from_path(path)
            .map_err(|e| format!("Failed to open CSV: {e}"))?;
        let headers: Vec<String> = rdr
            .headers()
            .map_err(|e| format!("Failed to read CSV headers: {e}"))?
            .iter()
            .map(|s| s.trim().to_string())
            .collect();
        let mut rows = Vec::new();
        for rec in rdr.records() {
            let rec = rec.map_err(|e| format!("CSV row error: {e}"))?;
            rows.push(rec.iter().map(|s| s.trim().to_string()).collect());
        }
        Ok((headers, rows))
    } else {
        let mut wb =
            open_workbook_auto(path).map_err(|e| format!("Failed to open Excel workbook: {e}"))?;
        let sheet_name = wb
            .sheet_names()
            .first()
            .cloned()
            .ok_or_else(|| "Workbook has no sheets".to_string())?;
        let range = wb
            .worksheet_range(&sheet_name)
            .map_err(|e| format!("Failed to read worksheet: {e}"))?;

        let mut iter = range.rows();
        let Some(first_row) = iter.next() else {
            return Ok((Vec::new(), Vec::new()));
        };
        let headers: Vec<String> = first_row.iter().map(cell_to_string).collect();
        let rows: Vec<Vec<String>> = iter
            .map(|r| r.iter().map(cell_to_string).collect())
            .collect();
        Ok((headers, rows))
    }
}

fn cell_to_string(c: &Data) -> String {
    match c {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Float(f) => {
            if (f.fract()).abs() < f64::EPSILON {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Data::Int(i) => i.to_string(),
        Data::Bool(b) => b.to_string(),
        Data::DateTime(dt) => dt.as_f64().to_string(),
        Data::DateTimeIso(s) => s.trim().to_string(),
        Data::DurationIso(s) => s.trim().to_string(),
        Data::Error(_) => String::new(),
    }
}

pub fn preview_spreadsheet(path: &Path) -> Result<ImportPreview, String> {
    let (headers, rows) = read_all_rows(path)?;
    let suggested_mapping = suggest_column_mapping(&headers);
    let total_rows = rows.len();
    let sample_rows = rows.into_iter().take(5).collect();
    Ok(ImportPreview {
        headers,
        suggested_mapping,
        sample_rows,
        total_rows,
    })
}

pub async fn import_spreadsheet(
    pool: &SqlitePool,
    path: &Path,
    mapping: ColumnMapping,
    strategy: DuplicateStrategy,
    today: NaiveDate,
) -> Result<ImportSummary, String> {
    let (_headers, rows) = read_all_rows(path)?;
    let mut existing = list_clients(pool, ClientFilter::default(), today).await?;
    let mut summary = ImportSummary::default();

    let get_col = |row: &[String], idx: Option<usize>| -> String {
        idx.and_then(|i| row.get(i))
            .map(|s| s.trim().to_string())
            .unwrap_or_default()
    };

    for (row_idx, row) in rows.iter().enumerate() {
        let business_name = get_col(row, mapping.business_name);
        let owner_name = get_col(row, mapping.owner_name);
        let id_number = get_col(row, mapping.id_number);
        let fsic_number = get_col(row, mapping.fsic_number);

        if business_name.is_empty() && owner_name.is_empty() && id_number.is_empty() {
            continue;
        }

        let record_number = {
            let v = get_col(row, mapping.record_number);
            if v.is_empty() {
                format!("#{:03}", row_idx + 1)
            } else {
                v
            }
        };

        let io_raw = get_col(row, mapping.io_date_issued);
        let fsic_raw = get_col(row, mapping.fsic_date_issued);
        let exp_raw = get_col(row, mapping.expiration_date);

        let input = ClientInput {
            record_number,
            id_number: id_number.clone(),
            business_name,
            owner_name,
            mobile_number: get_col(row, mapping.mobile_number),
            address: String::new(),
            occupancy_type: "Business".to_string(),
            certificate_type: "FSIC_BUSINESS".to_string(),
            io_date_issued: normalize_excel_date(&io_raw),
            notice_of_fsi: get_col(row, mapping.notice_of_fsi),
            inspection_team: get_col(row, mapping.inspection_team),
            fsic_number: fsic_number.clone(),
            fsic_date_issued: normalize_excel_date(&fsic_raw),
            expiration_date: normalize_excel_date(&exp_raw),
            notes: String::new(),
        };

        let duplicate_idx = existing.iter().position(|c| {
            (!id_number.is_empty() && c.id_number.eq_ignore_ascii_case(&id_number))
                || (!fsic_number.is_empty() && c.fsic_number.eq_ignore_ascii_case(&fsic_number))
        });

        match (duplicate_idx, strategy) {
            (Some(_), DuplicateStrategy::SkipDuplicates) => {
                summary.skipped_duplicates += 1;
            }
            (Some(idx), DuplicateStrategy::UpdateExisting) => {
                let target_id = existing[idx].id;
                match update_client(pool, target_id, input, today).await {
                    Ok(updated) => {
                        existing[idx] = updated;
                        summary.updated_existing += 1;
                    }
                    Err(e) => summary.errors.push(format!("Row {}: {e}", row_idx + 2)),
                }
            }
            _ => match create_client(pool, input, today).await {
                Ok(created) => {
                    existing.push(created);
                    summary.imported_new += 1;
                }
                Err(e) => summary.errors.push(format!("Row {}: {e}", row_idx + 2)),
            },
        }
    }

    Ok(summary)
}

const EXPORT_HEADERS: [&str; 17] = [
    "Number",
    "ID Number",
    "Certificate Type",
    "Business Name",
    "Occupancy Type",
    "Address",
    "Name of Owner/Representative",
    "Mobile Number",
    "IO Date Issued",
    "Notice of FSI",
    "Inspection Team",
    "FSIC Number",
    "FSIC Date Issued",
    "Expiration Date",
    "Countdown",
    "Reminder Status",
    "Notes",
];

fn record_export_row(r: &ClientRecord) -> [&str; 17] {
    [
        r.record_number.as_str(),
        r.id_number.as_str(),
        r.certificate_type.as_str(),
        r.business_name.as_str(),
        r.occupancy_type.as_str(),
        r.address.as_str(),
        r.owner_name.as_str(),
        r.mobile_number.as_str(),
        r.io_date_issued.as_deref().unwrap_or(""),
        r.notice_of_fsi.as_str(),
        r.inspection_team.as_str(),
        r.fsic_number.as_str(),
        r.fsic_date_issued.as_deref().unwrap_or(""),
        r.expiration_date.as_deref().unwrap_or(""),
        r.countdown_badge.as_str(),
        r.reminder_status.as_str(),
        r.notes.as_str(),
    ]
}

pub fn export_clients_csv(records: &[ClientRecord], path: &Path) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let mut wtr =
        csv::Writer::from_path(path).map_err(|e| format!("Failed to create CSV file: {e}"))?;
    wtr.write_record(EXPORT_HEADERS).map_err(|e| e.to_string())?;

    for r in records {
        wtr.write_record(record_export_row(r))
            .map_err(|e| e.to_string())?;
    }
    wtr.flush().map_err(|e| e.to_string())?;
    Ok(records.len())
}

pub fn export_clients_xlsx(records: &[ClientRecord], path: &Path) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    let _ = worksheet.set_name("FSAssist Records");
    let header_format = Format::new()
        .set_bold()
        .set_background_color(Color::RGB(0xC92A2A))
        .set_font_color(Color::White);

    for (col, h) in EXPORT_HEADERS.iter().enumerate() {
        worksheet
            .write_string_with_format(0, col as u16, *h, &header_format)
            .map_err(|e| e.to_string())?;
    }

    for (idx, r) in records.iter().enumerate() {
        let row = (idx + 1) as u32;
        let cols = record_export_row(r);
        for (col, val) in cols.iter().enumerate() {
            worksheet
                .write_string(row, col as u16, *val)
                .map_err(|e| e.to_string())?;
        }
    }

    worksheet.autofit();
    workbook
        .save(path)
        .map_err(|e| format!("Failed to save XLSX: {e}"))?;
    Ok(records.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_excel_date_normalization_and_intra_file_duplicates() {
        assert_eq!(normalize_excel_date("2025-12-12"), Some("2025-12-12".into()));
        assert_eq!(normalize_excel_date("12/15/2025"), Some("2025-12-15".into()));
        assert_eq!(normalize_excel_date("46003"), Some("2025-12-12".into()));

        let pool = crate::db::init_memory_db().await.unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();
        let tmp_csv = std::env::temp_dir().join("fsassist_rust_dup_test.csv");
        std::fs::write(
            &tmp_csv,
            "Number,ID Number,IO Date Issued,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n\
             #001,ID-200,12/01/2025,Compliant,Team A,FSIC-200,46003,Ana Reyes,Reyes Pharmacy,09171112222\n\
             #002,ID-200,12/05/2025,Compliant,Team B,FSIC-200,2025-12-12,Ana Reyes,Reyes Dup,09171112222\n",
        )
        .unwrap();

        let preview = preview_spreadsheet(&tmp_csv).unwrap();
        let summary = import_spreadsheet(
            &pool,
            &tmp_csv,
            preview.suggested_mapping,
            DuplicateStrategy::SkipDuplicates,
            today,
        )
        .await
        .unwrap();

        assert_eq!(summary.imported_new, 1);
        assert_eq!(summary.skipped_duplicates, 1);
        let _ = std::fs::remove_file(&tmp_csv);
    }

    #[tokio::test]
    async fn test_export_csv_and_xlsx_write_all_17_station_columns_to_target_path() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();
        let created = create_client(
            &pool,
            ClientInput {
                record_number: "#088".into(),
                id_number: "ID-2026-088".into(),
                business_name: "Poblacion Supply House".into(),
                owner_name: "Juan Dela Cruz".into(),
                mobile_number: "09175550888".into(),
                address: "45 Mabini St.".into(),
                occupancy_type: "Mercantile".into(),
                certificate_type: "FSIC_BUSINESS".into(),
                io_date_issued: Some("2025-12-01".into()),
                notice_of_fsi: "Passed".into(),
                inspection_team: "SFO2 Reyes".into(),
                fsic_number: "FSIC-26-088".into(),
                fsic_date_issued: Some("2025-12-05".into()),
                expiration_date: None,
                notes: "Sprinkler tested".into(),
            },
            today,
        )
        .await
        .unwrap();

        let csv_out = std::env::temp_dir().join("fsassist_export_17col_test.csv");
        let xlsx_out = std::env::temp_dir().join("fsassist_export_17col_test.xlsx");

        let csv_count = export_clients_csv(&[created.clone()], &csv_out).unwrap();
        let xlsx_count = export_clients_xlsx(&[created], &xlsx_out).unwrap();
        assert_eq!(csv_count, 1);
        assert_eq!(xlsx_count, 1);

        let csv_text = std::fs::read_to_string(&csv_out).unwrap();
        assert!(csv_text.contains("Certificate Type"));
        assert!(csv_text.contains("Occupancy Type"));
        assert!(csv_text.contains("Address"));
        assert!(csv_text.contains("Notes"));
        assert!(csv_text.contains("45 Mabini St."));
        assert!(csv_text.contains("Sprinkler tested"));

        let (xlsx_headers, xlsx_rows) = read_all_rows(&xlsx_out).unwrap();
        assert_eq!(xlsx_headers.len(), 17);
        assert_eq!(xlsx_rows.len(), 1);
        assert!(xlsx_headers.contains(&"Certificate Type".to_string()));

        let _ = std::fs::remove_file(&csv_out);
        let _ = std::fs::remove_file(&xlsx_out);
    }
}
