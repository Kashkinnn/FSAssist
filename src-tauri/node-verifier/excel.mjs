import fs from "node:fs";
import { create_client, list_clients, update_client } from "./clients.mjs";

export function normalize_excel_date(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // MM/DD/YYYY or DD/MM/YYYY
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (slash) {
    let p1 = Number(slash[1]);
    let p2 = Number(slash[2]);
    const yyyy = Number(slash[3]);
    let mm = p1;
    let dd = p2;
    if (p1 > 12 && p2 <= 12) {
      dd = p1;
      mm = p2;
    }
    return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  }

  // Excel serial date (days since 1899-12-30)
  const serial = Number(trimmed);
  if (!Number.isNaN(serial) && serial >= 20000 && serial <= 80000) {
    const epochMs = Date.UTC(1899, 11, 30);
    const dt = new Date(epochMs + Math.trunc(serial) * 86400000);
    return dt.toISOString().slice(0, 10);
  }

  return null;
}

export function suggest_column_mapping(headers) {
  const map = {
    record_number: null,
    id_number: null,
    business_name: null,
    owner_name: null,
    mobile_number: null,
    io_date_issued: null,
    notice_of_fsi: null,
    inspection_team: null,
    fsic_number: null,
    fsic_date_issued: null,
    expiration_date: null,
  };

  headers.forEach((h, idx) => {
    const norm = String(h || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

    if (
      map.id_number === null &&
      (norm.includes("id number") || norm === "id" || norm === "id no")
    ) {
      map.id_number = idx;
    } else if (
      map.fsic_number === null &&
      (norm.includes("fsic number") ||
        norm.includes("fsic no") ||
        norm === "fsic")
    ) {
      map.fsic_number = idx;
    } else if (
      map.fsic_date_issued === null &&
      norm.includes("fsic") &&
      norm.includes("date")
    ) {
      map.fsic_date_issued = idx;
    } else if (
      map.io_date_issued === null &&
      norm.includes("io") &&
      norm.includes("date")
    ) {
      map.io_date_issued = idx;
    } else if (
      map.notice_of_fsi === null &&
      (norm.includes("notice") || norm.includes("fsi"))
    ) {
      map.notice_of_fsi = idx;
    } else if (
      map.inspection_team === null &&
      (norm.includes("inspection team") ||
        norm.includes("inspector") ||
        norm === "team")
    ) {
      map.inspection_team = idx;
    } else if (
      map.owner_name === null &&
      (norm.includes("owner") || norm.includes("representative"))
    ) {
      map.owner_name = idx;
    } else if (
      map.business_name === null &&
      (norm.includes("business") || norm.includes("establishment"))
    ) {
      map.business_name = idx;
    } else if (
      map.mobile_number === null &&
      (norm.includes("mobile") ||
        norm.includes("contact") ||
        norm.includes("phone"))
    ) {
      map.mobile_number = idx;
    } else if (
      map.expiration_date === null &&
      (norm.includes("expiration") || norm.includes("expiry"))
    ) {
      map.expiration_date = idx;
    } else if (
      map.record_number === null &&
      (norm === "number" || norm === "no" || norm.includes("record number"))
    ) {
      map.record_number = idx;
    }
  });

  return map;
}

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function readCsvFile(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = parseCsvLine(lines[0]);
  const rows = lines.slice(1).map(parseCsvLine);
  return { headers, rows };
}

export function preview_spreadsheet(filePath) {
  const { headers, rows } = readCsvFile(filePath);
  return {
    headers,
    suggested_mapping: suggest_column_mapping(headers),
    sample_rows: rows.slice(0, 5),
    total_rows: rows.length,
  };
}

export function import_spreadsheet(
  db,
  filePath,
  mapping,
  strategy = "SkipDuplicates",
  todayStr
) {
  const { rows } = readCsvFile(filePath);
  const existing = list_clients(db, {}, todayStr);
  const summary = {
    imported_new: 0,
    updated_existing: 0,
    skipped_duplicates: 0,
    errors: [],
  };

  const getCol = (row, idx) =>
    idx !== null && idx !== undefined && row[idx] !== undefined
      ? String(row[idx]).trim()
      : "";

  rows.forEach((row, idx) => {
    const business_name = getCol(row, mapping.business_name);
    const owner_name = getCol(row, mapping.owner_name);
    const id_number = getCol(row, mapping.id_number);
    const fsic_number = getCol(row, mapping.fsic_number);

    if (!business_name && !owner_name && !id_number) return;

    const record_number =
      getCol(row, mapping.record_number) || `#${String(idx + 1).padStart(3, "0")}`;

    const input = {
      record_number,
      id_number,
      business_name,
      owner_name,
      mobile_number: getCol(row, mapping.mobile_number),
      io_date_issued: normalize_excel_date(getCol(row, mapping.io_date_issued)),
      notice_of_fsi: getCol(row, mapping.notice_of_fsi),
      inspection_team: getCol(row, mapping.inspection_team),
      fsic_number,
      fsic_date_issued: normalize_excel_date(
        getCol(row, mapping.fsic_date_issued)
      ),
      expiration_date: normalize_excel_date(
        getCol(row, mapping.expiration_date)
      ),
      notes: "",
    };

    const dupIdx = existing.findIndex(
      (c) =>
        (id_number && c.id_number.toLowerCase() === id_number.toLowerCase()) ||
        (fsic_number &&
          c.fsic_number.toLowerCase() === fsic_number.toLowerCase())
    );

    if (dupIdx !== -1 && strategy === "SkipDuplicates") {
      summary.skipped_duplicates += 1;
    } else if (dupIdx !== -1 && strategy === "UpdateExisting") {
      const updated = update_client(db, existing[dupIdx].id, input, todayStr);
      existing[dupIdx] = updated;
      summary.updated_existing += 1;
    } else {
      const created = create_client(db, input, todayStr);
      existing.push(created);
      summary.imported_new += 1;
    }
  });

  return summary;
}

function csvEscape(val) {
  const s = String(val ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function export_clients_csv(records, filePath) {
  const headers = [
    "Number",
    "ID Number",
    "IO Date Issued",
    "Notice of FSI",
    "Inspection Team",
    "FSIC Number",
    "FSIC Date Issued",
    "Expiration Date",
    "Name of Owner/Representative",
    "Business Name",
    "Mobile Number",
    "Countdown",
    "Reminder Status",
  ];
  const lines = [headers.join(",")];
  for (const r of records) {
    lines.push(
      [
        r.record_number,
        r.id_number,
        r.io_date_issued || "",
        r.notice_of_fsi,
        r.inspection_team,
        r.fsic_number,
        r.fsic_date_issued || "",
        r.expiration_date || "",
        r.owner_name,
        r.business_name,
        r.mobile_number,
        r.countdown_badge,
        r.reminder_status,
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  fs.writeFileSync(filePath, lines.join("\n") + "\n", "utf8");
  return records.length;
}
