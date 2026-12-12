use crate::clients::{
    create_client, list_clients, update_client, ClientFilter, ClientInput, ClientRecord,
};
use calamine::{open_workbook_auto, Data, Reader};
use chrono::{Datelike, Duration, NaiveDate};
use rust_xlsxwriter::{Color, ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StationExportMeta {
    pub province: String,
    pub municipality: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ColumnMapping {
    pub record_number: Option<usize>,
    pub id_number: Option<usize>,
    pub business_name: Option<usize>,
    pub owner_name: Option<usize>,
    pub mobile_number: Option<usize>,
    #[serde(default)]
    pub address: Option<usize>,
    #[serde(default)]
    pub occupancy_type: Option<usize>,
    pub io_date_issued: Option<usize>,
    pub notice_of_fsi: Option<usize>,
    pub inspection_team: Option<usize>,
    pub fsic_number: Option<usize>,
    pub fsic_date_issued: Option<usize>,
    pub expiration_date: Option<usize>,
    #[serde(default)]
    pub notes: Option<usize>,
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

fn format_mdy_date(iso_opt: Option<&str>) -> String {
    let Some(raw) = iso_opt else {
        return String::new();
    };
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(d) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return format!("{}/{}/{}", d.month(), d.day(), d.year());
    }
    trimmed.to_string()
}

fn parse_excel_datetime(iso_opt: Option<&str>) -> Option<ExcelDateTime> {
    let raw = iso_opt?.trim();
    if raw.is_empty() {
        return None;
    }
    let d = NaiveDate::parse_from_str(raw, "%Y-%m-%d").ok()?;
    ExcelDateTime::from_ymd(d.year() as u16, d.month() as u8, d.day() as u8).ok()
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

        if map.id_number.is_none()
            && (norm.contains("id number") || norm == "id" || norm == "id no")
        {
            map.id_number = Some(idx);
        } else if map.fsic_number.is_none()
            && (norm.contains("fsic number") || norm.contains("fsic no") || norm == "fsic")
        {
            map.fsic_number = Some(idx);
        } else if map.fsic_date_issued.is_none() && norm.contains("fsic") && norm.contains("date") {
            map.fsic_date_issued = Some(idx);
        } else if map.io_date_issued.is_none()
            && ((norm.contains("io") && norm.contains("date"))
                || (norm.contains("inspection") && norm.contains("date")))
        {
            map.io_date_issued = Some(idx);
        } else if map.notice_of_fsi.is_none() && (norm.contains("notice") || norm.contains("fsi")) {
            map.notice_of_fsi = Some(idx);
        } else if map.inspection_team.is_none()
            && (norm.contains("inspection team") || norm.contains("inspector") || norm == "team")
        {
            map.inspection_team = Some(idx);
        } else if map.owner_name.is_none()
            && (norm.contains("owner")
                || norm.contains("representative")
                || norm.contains("contact person")
                || norm.contains("client name"))
        {
            map.owner_name = Some(idx);
        } else if map.occupancy_type.is_none()
            && (norm.contains("nature")
                || norm.contains("type of business")
                || norm.contains("occupancy"))
        {
            map.occupancy_type = Some(idx);
        } else if map.business_name.is_none()
            && (norm.contains("establishment") || norm.contains("business"))
        {
            map.business_name = Some(idx);
        } else if map.address.is_none() && norm.contains("address") {
            map.address = Some(idx);
        } else if map.mobile_number.is_none()
            && (norm.contains("mobile") || norm.contains("contact") || norm.contains("phone"))
        {
            map.mobile_number = Some(idx);
        } else if map.expiration_date.is_none()
            && (norm.contains("expiration") || norm.contains("expiry"))
        {
            map.expiration_date = Some(idx);
        } else if map.notes.is_none() && (norm.contains("remark") || norm.contains("note")) {
            map.notes = Some(idx);
        } else if map.record_number.is_none()
            && (norm == "number" || norm == "no" || norm.contains("record number"))
        {
            map.record_number = Some(idx);
        }
    }
    map
}

fn is_header_row_candidate(row: &[String]) -> bool {
    let non_empty: Vec<String> = row
        .iter()
        .map(|c| c.trim().to_lowercase())
        .filter(|c| !c.is_empty())
        .collect();
    if non_empty.len() < 3 {
        return false;
    }
    non_empty.iter().any(|c| {
        c.contains("establishment")
            || c.contains("business")
            || c.contains("fsic")
            || c.contains("owner")
            || c.contains("contact person")
            || c.contains("province")
    })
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

        let all_rows: Vec<Vec<String>> = range
            .rows()
            .map(|r| r.iter().map(cell_to_string).collect())
            .collect();

        if all_rows.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }

        // Scan the first 10 rows to locate the true header row (e.g. Row 3 in BFP Annex A/B workbooks)
        let header_idx = all_rows
            .iter()
            .take(10)
            .position(|r| is_header_row_candidate(r))
            .unwrap_or(0);

        let headers = all_rows[header_idx].clone();
        let rows = all_rows[header_idx + 1..]
            .iter()
            .filter(|r| r.iter().any(|c| !c.trim().is_empty()))
            .cloned()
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

        let resolved_id_number = if id_number.is_empty() {
            if !fsic_number.is_empty() {
                fsic_number.clone()
            } else {
                format!("ID-{:04}", row_idx + 1)
            }
        } else {
            id_number.clone()
        };

        let occupancy_raw = get_col(row, mapping.occupancy_type);
        let occupancy_type = if occupancy_raw.is_empty() {
            "Business".to_string()
        } else {
            occupancy_raw
        };

        let io_raw = get_col(row, mapping.io_date_issued);
        let fsic_raw = get_col(row, mapping.fsic_date_issued);
        let exp_raw = get_col(row, mapping.expiration_date);

        let input = ClientInput {
            record_number,
            id_number: resolved_id_number.clone(),
            business_name,
            owner_name,
            mobile_number: get_col(row, mapping.mobile_number),
            address: get_col(row, mapping.address),
            occupancy_type,
            certificate_type: "FSIC_BUSINESS".to_string(),
            io_date_issued: normalize_excel_date(&io_raw),
            notice_of_fsi: get_col(row, mapping.notice_of_fsi),
            inspection_team: get_col(row, mapping.inspection_team),
            fsic_number: fsic_number.clone(),
            fsic_date_issued: normalize_excel_date(&fsic_raw),
            expiration_date: normalize_excel_date(&exp_raw),
            notes: get_col(row, mapping.notes),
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

pub const ANNEX_A_HEADERS: [&str; 11] = [
    "NO.",
    "PROVINCE",
    "CITY/MUNICIPALITY",
    "NAME OF ESTABLISHMENT (REFLECTED ON THE CERTIFICATE)",
    "ADDRESS",
    "CONTACT PERSON (CLIENT NAME)",
    "CONTACT NUMBER",
    "NATURE/TYPE OF BUSINESS",
    "LATEST FSIC NUMBER",
    "DATE OF FSIC ISSUED",
    "LATEST DATE OF INSPECTION",
];

pub const ANNEX_B_HEADERS: [&str; 12] = [
    "NO.",
    "PROVINCE",
    "CITY/MUNICIPALITY",
    "NAME OF ESTABLISHMENT (REFLECTED ON THE CERTIFICATE)",
    "ADDRESS",
    "CONTACT PERSON (CLIENT NAME)",
    "CONTACT NUMBER",
    "NATURE/TYPE OF BUSINESS",
    "LATEST FSIC NUMBER",
    "DATE OF FSIC ISSUED",
    "LATEST DATE OF INSPECTION",
    "REMARKS",
];

pub fn export_clients_csv(
    records: &[ClientRecord],
    path: &Path,
    meta: &StationExportMeta,
) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let mut wtr =
        csv::Writer::from_path(path).map_err(|e| format!("Failed to create CSV file: {e}"))?;
    wtr.write_record(ANNEX_B_HEADERS)
        .map_err(|e| e.to_string())?;

    for (idx, r) in records.iter().enumerate() {
        let no_str = (idx + 1).to_string();
        let fsic_date = format_mdy_date(r.fsic_date_issued.as_deref());
        let io_date = format_mdy_date(r.io_date_issued.as_deref());
        wtr.write_record([
            no_str.as_str(),
            meta.province.as_str(),
            meta.municipality.as_str(),
            r.business_name.as_str(),
            r.address.as_str(),
            r.owner_name.as_str(),
            r.mobile_number.as_str(),
            r.occupancy_type.as_str(),
            r.fsic_number.as_str(),
            fsic_date.as_str(),
            io_date.as_str(),
            r.notes.as_str(),
        ])
        .map_err(|e| e.to_string())?;
    }
    wtr.flush().map_err(|e| e.to_string())?;
    Ok(records.len())
}

fn write_annex_sheet(
    worksheet: &mut rust_xlsxwriter::Worksheet,
    records: &[ClientRecord],
    meta: &StationExportMeta,
    col_offset: u16,
    include_remarks: bool,
    title_text: &str,
    merge_title_end_col: Option<u16>,
) -> Result<(), String> {
    let title_format = Format::new().set_bold().set_font_size(12);
    let header_format = Format::new()
        .set_bold()
        .set_text_wrap()
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_background_color(Color::RGB(0xF2F2F2))
        .set_border(FormatBorder::Thin);
    let center_cell = Format::new()
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_border(FormatBorder::Thin);
    let left_cell = Format::new()
        .set_align(FormatAlign::Left)
        .set_align(FormatAlign::VerticalCenter)
        .set_border(FormatBorder::Thin);
    let date_cell = Format::new()
        .set_num_format("m/d/yyyy")
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_border(FormatBorder::Thin);

    // Row 1 (index 0): Annex title
    if let Some(end_col) = merge_title_end_col {
        worksheet
            .merge_range(0, col_offset, 0, end_col, title_text, &title_format)
            .map_err(|e| e.to_string())?;
    } else {
        worksheet
            .write_string_with_format(0, col_offset, title_text, &title_format)
            .map_err(|e| e.to_string())?;
    }

    // Row 3 (index 2): Column headers
    let _ = worksheet.set_row_height(2, 34);
    let headers: &[&str] = if include_remarks {
        &ANNEX_B_HEADERS
    } else {
        &ANNEX_A_HEADERS
    };
    for (i, h) in headers.iter().enumerate() {
        worksheet
            .write_string_with_format(2, col_offset + i as u16, *h, &header_format)
            .map_err(|e| e.to_string())?;
    }

    // Row 4+ (index 3+): Client records
    for (idx, r) in records.iter().enumerate() {
        let row = (idx + 3) as u32;
        worksheet
            .write_number_with_format(row, col_offset, (idx + 1) as f64, &center_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 1, &meta.province, &center_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 2, &meta.municipality, &center_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 3, &r.business_name, &left_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 4, &r.address, &left_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 5, &r.owner_name, &left_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 6, &r.mobile_number, &center_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 7, &r.occupancy_type, &center_cell)
            .map_err(|e| e.to_string())?;
        worksheet
            .write_string_with_format(row, col_offset + 8, &r.fsic_number, &center_cell)
            .map_err(|e| e.to_string())?;

        if let Some(dt) = parse_excel_datetime(r.fsic_date_issued.as_deref()) {
            worksheet
                .write_datetime_with_format(row, col_offset + 9, &dt, &date_cell)
                .map_err(|e| e.to_string())?;
        } else {
            worksheet
                .write_string_with_format(
                    row,
                    col_offset + 9,
                    format_mdy_date(r.fsic_date_issued.as_deref()),
                    &center_cell,
                )
                .map_err(|e| e.to_string())?;
        }

        if let Some(dt) = parse_excel_datetime(r.io_date_issued.as_deref()) {
            worksheet
                .write_datetime_with_format(row, col_offset + 10, &dt, &date_cell)
                .map_err(|e| e.to_string())?;
        } else {
            worksheet
                .write_string_with_format(
                    row,
                    col_offset + 10,
                    format_mdy_date(r.io_date_issued.as_deref()),
                    &center_cell,
                )
                .map_err(|e| e.to_string())?;
        }

        if include_remarks {
            worksheet
                .write_string_with_format(row, col_offset + 11, &r.notes, &left_cell)
                .map_err(|e| e.to_string())?;
        }
    }

    // Set clean readable column widths matching BFP Annex layout
    let widths: &[f64] = if include_remarks {
        &[6.0, 14.0, 18.0, 38.0, 22.0, 28.0, 16.0, 18.0, 18.0, 16.0, 18.0, 24.0]
    } else {
        &[6.0, 14.0, 18.0, 38.0, 22.0, 28.0, 16.0, 18.0, 18.0, 16.0, 18.0]
    };
    if col_offset > 0 {
        let _ = worksheet.set_column_width(0, 4.0);
    }
    for (i, w) in widths.iter().enumerate() {
        let _ = worksheet.set_column_width(col_offset + i as u16, *w);
    }

    Ok(())
}

pub fn export_clients_xlsx(
    records: &[ClientRecord],
    path: &Path,
    meta: &StationExportMeta,
) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let mut workbook = Workbook::new();

    // Sheet 1: ANNEX A (FOR LGU)
    {
        let sheet_a = workbook.add_worksheet();
        let _ = sheet_a.set_name("ANNEX A (FOR LGU)");
        write_annex_sheet(
            sheet_a,
            records,
            meta,
            0,
            false,
            "ANNEX A (FOR LGU COPY)",
            None,
        )?;
    }

    // Sheet 2: ANNEX B (FOR FSES OPFM)
    {
        let sheet_b = workbook.add_worksheet();
        let _ = sheet_b.set_name("ANNEX B (FOR FSES OPFM)");
        write_annex_sheet(
            sheet_b,
            records,
            meta,
            1,
            true,
            "ANNEX B (FOR FSES OPFM REPORT)",
            Some(4),
        )?;
    }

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
        assert_eq!(normalize_excel_date("1/7/2025"), Some("2025-01-07".into()));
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
    async fn test_export_and_reimport_bfp_annex_a_and_annex_b_format() {
        let pool = crate::db::init_memory_db().await.unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();
        let created = create_client(
            &pool,
            ClientInput {
                record_number: "#088".into(),
                id_number: "ID-2026-088".into(),
                business_name: "Jasmin Manego Sari-sari Store".into(),
                owner_name: "Romel Manego".into(),
                mobile_number: "09693145272".into(),
                address: "Sta. Lucia".into(),
                occupancy_type: "Mercantile".into(),
                certificate_type: "FSIC_BUSINESS".into(),
                io_date_issued: Some("2025-07-01".into()),
                notice_of_fsi: "Passed".into(),
                inspection_team: "SFO2 Reyes".into(),
                fsic_number: "70206-96820".into(),
                fsic_date_issued: Some("2025-01-07".into()),
                expiration_date: None,
                notes: "closed".into(),
            },
            today,
        )
        .await
        .unwrap();

        let meta = StationExportMeta {
            province: "CEBU".into(),
            municipality: "Asturias".into(),
        };

        let csv_out = std::env::temp_dir().join("fsassist_annex_test.csv");
        let xlsx_out = std::env::temp_dir().join("fsassist_annex_test.xlsx");

        let csv_count = export_clients_csv(&[created.clone()], &csv_out, &meta).unwrap();
        let xlsx_count = export_clients_xlsx(&[created], &xlsx_out, &meta).unwrap();
        assert_eq!(csv_count, 1);
        assert_eq!(xlsx_count, 1);

        // Verify CSV matches Annex B columns & M/D/YYYY date format
        let csv_text = std::fs::read_to_string(&csv_out).unwrap();
        assert!(csv_text.contains("NAME OF ESTABLISHMENT (REFLECTED ON THE CERTIFICATE)"));
        assert!(csv_text.contains("CONTACT PERSON (CLIENT NAME)"));
        assert!(csv_text.contains("NATURE/TYPE OF BUSINESS"));
        assert!(csv_text.contains("LATEST FSIC NUMBER"));
        assert!(csv_text.contains("DATE OF FSIC ISSUED"));
        assert!(csv_text.contains("LATEST DATE OF INSPECTION"));
        assert!(csv_text.contains("REMARKS"));
        assert!(csv_text.contains("CEBU,Asturias,Jasmin Manego Sari-sari Store,Sta. Lucia,Romel Manego,09693145272,Mercantile,70206-96820,1/7/2025,7/1/2025,closed"));

        // Verify XLSX has exact 2 sheets: ANNEX A (FOR LGU) and ANNEX B (FOR FSES OPFM)
        let mut wb = open_workbook_auto(&xlsx_out).unwrap();
        assert_eq!(
            wb.sheet_names(),
            vec![
                "ANNEX A (FOR LGU)".to_string(),
                "ANNEX B (FOR FSES OPFM)".to_string()
            ]
        );

        let range_a = wb.worksheet_range("ANNEX A (FOR LGU)").unwrap();
        assert_eq!(cell_to_string(&range_a[(0, 0)]), "ANNEX A (FOR LGU COPY)");
        assert_eq!(cell_to_string(&range_a[(2, 0)]), "NO.");
        assert_eq!(cell_to_string(&range_a[(2, 1)]), "PROVINCE");
        assert_eq!(cell_to_string(&range_a[(2, 2)]), "CITY/MUNICIPALITY");
        assert_eq!(
            cell_to_string(&range_a[(2, 3)]),
            "NAME OF ESTABLISHMENT (REFLECTED ON THE CERTIFICATE)"
        );
        assert_eq!(cell_to_string(&range_a[(3, 0)]), "1");
        assert_eq!(cell_to_string(&range_a[(3, 1)]), "CEBU");
        assert_eq!(cell_to_string(&range_a[(3, 2)]), "Asturias");
        assert_eq!(
            cell_to_string(&range_a[(3, 3)]),
            "Jasmin Manego Sari-sari Store"
        );

        let range_b = wb.worksheet_range("ANNEX B (FOR FSES OPFM)").unwrap();
        assert_eq!(range_b.start(), Some((0, 1)));
        assert_eq!(
            cell_to_string(range_b.get_value((0, 1)).unwrap()),
            "ANNEX B (FOR FSES OPFM REPORT)"
        );
        assert_eq!(cell_to_string(range_b.get_value((2, 1)).unwrap()), "NO.");
        assert_eq!(
            cell_to_string(range_b.get_value((2, 12)).unwrap()),
            "REMARKS"
        );
        assert_eq!(
            cell_to_string(range_b.get_value((3, 12)).unwrap()),
            "closed"
        );

        // Verify re-importing the Annex A workbook detects Row 3 headers & maps all fields accurately
        let preview = preview_spreadsheet(&xlsx_out).unwrap();
        assert_eq!(preview.headers.len(), 11);
        assert_eq!(preview.suggested_mapping.business_name, Some(3));
        assert_eq!(preview.suggested_mapping.address, Some(4));
        assert_eq!(preview.suggested_mapping.owner_name, Some(5));
        assert_eq!(preview.suggested_mapping.mobile_number, Some(6));
        assert_eq!(preview.suggested_mapping.occupancy_type, Some(7));
        assert_eq!(preview.suggested_mapping.fsic_number, Some(8));
        assert_eq!(preview.suggested_mapping.fsic_date_issued, Some(9));
        assert_eq!(preview.suggested_mapping.io_date_issued, Some(10));

        let _ = std::fs::remove_file(&csv_out);
        let _ = std::fs::remove_file(&xlsx_out);
    }
}
