import {
  compute_expiration_date,
  calculate_countdown_badge,
} from "./countdown.mjs";

function resolveExpirationDate(fsicDateIssued, expirationDate) {
  if (typeof expirationDate === "string" && expirationDate.trim()) {
    return expirationDate.trim();
  }
  return compute_expiration_date(fsicDateIssued);
}

function hydrateRecord(row, todayStr) {
  const info = calculate_countdown_badge(row.expiration_date, todayStr);
  return {
    id: Number(row.id),
    record_number: row.record_number,
    id_number: row.id_number,
    business_name: row.business_name,
    owner_name: row.owner_name,
    mobile_number: row.mobile_number,
    address: row.address || "",
    occupancy_type: row.occupancy_type || "Business",
    certificate_type: row.certificate_type || "FSIC_BUSINESS",
    io_date_issued: row.io_date_issued || null,
    notice_of_fsi: row.notice_of_fsi,
    inspection_team: row.inspection_team,
    fsic_number: row.fsic_number,
    fsic_date_issued: row.fsic_date_issued || null,
    expiration_date: row.expiration_date || null,
    reminder_status: row.reminder_status,
    last_reminded_at: row.last_reminded_at || null,
    notes: row.notes || "",
    days_left: info.days_left,
    countdown_badge: info.badge_text,
    expiry_bucket: info.bucket,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function get_client_by_id(db, id, todayStr) {
  const row = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
  if (!row) throw new Error(`Client not found: ${id}`);
  return hydrateRecord(row, todayStr);
}

export function create_client(db, input, todayStr) {
  const now = new Date().toISOString();
  const fsicDate = input.fsic_date_issued?.trim() || null;
  const ioDate = input.io_date_issued?.trim() || null;
  const exp = resolveExpirationDate(fsicDate, input.expiration_date);
  const occType = (input.occupancy_type || "").trim() || "Business";
  const certType = (input.certificate_type || "").trim() || "FSIC_BUSINESS";

  const res = db
    .prepare(
      `INSERT INTO clients (
        record_number, id_number, business_name, owner_name, mobile_number,
        address, occupancy_type, certificate_type,
        io_date_issued, notice_of_fsi, inspection_team, fsic_number, fsic_date_issued,
        expiration_date, reminder_status, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`
    )
    .run(
      (input.record_number || "").trim(),
      (input.id_number || "").trim(),
      (input.business_name || "").trim(),
      (input.owner_name || "").trim(),
      (input.mobile_number || "").trim(),
      (input.address || "").trim(),
      occType,
      certType,
      ioDate,
      (input.notice_of_fsi || "").trim(),
      (input.inspection_team || "").trim(),
      (input.fsic_number || "").trim(),
      fsicDate,
      exp,
      (input.notes || "").trim(),
      now,
      now
    );

  return get_client_by_id(db, Number(res.lastInsertRowid), todayStr);
}

export function update_client(db, id, input, todayStr) {
  const now = new Date().toISOString();
  const fsicDate = input.fsic_date_issued?.trim() || null;
  const ioDate = input.io_date_issued?.trim() || null;
  const exp = resolveExpirationDate(fsicDate, input.expiration_date);
  const occType = (input.occupancy_type || "").trim() || "Business";
  const certType = (input.certificate_type || "").trim() || "FSIC_BUSINESS";

  db.prepare(
    `UPDATE clients SET
      record_number = ?, id_number = ?, business_name = ?, owner_name = ?, mobile_number = ?,
      address = ?, occupancy_type = ?, certificate_type = ?,
      io_date_issued = ?, notice_of_fsi = ?, inspection_team = ?, fsic_number = ?,
      fsic_date_issued = ?, expiration_date = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    (input.record_number || "").trim(),
    (input.id_number || "").trim(),
    (input.business_name || "").trim(),
    (input.owner_name || "").trim(),
    (input.mobile_number || "").trim(),
    (input.address || "").trim(),
    occType,
    certType,
    ioDate,
    (input.notice_of_fsi || "").trim(),
    (input.inspection_team || "").trim(),
    (input.fsic_number || "").trim(),
    fsicDate,
    exp,
    (input.notes || "").trim(),
    now,
    id
  );

  return get_client_by_id(db, id, todayStr);
}

export function delete_client(db, id) {
  db.prepare("DELETE FROM clients WHERE id = ?").run(id);
}

export function list_clients(db, filter = {}, todayStr) {
  const rows = db
    .prepare(
      `SELECT * FROM clients
       ORDER BY CASE WHEN expiration_date IS NULL OR expiration_date = '' THEN 1 ELSE 0 END,
                expiration_date ASC, id DESC`
    )
    .all();

  const needle = (filter.search || "").trim().toLowerCase();
  const bucket = (filter.bucket || "").trim().toUpperCase();
  const certType = (filter.certificate_type || "").trim().toUpperCase();

  return rows
    .map((r) => hydrateRecord(r, todayStr))
    .filter((rec) => {
      if (certType && certType !== "ALL") {
        if (rec.certificate_type.toUpperCase() !== certType) return false;
      }
      if (needle) {
        const hit =
          rec.record_number.toLowerCase().includes(needle) ||
          rec.id_number.toLowerCase().includes(needle) ||
          rec.business_name.toLowerCase().includes(needle) ||
          rec.owner_name.toLowerCase().includes(needle) ||
          rec.fsic_number.toLowerCase().includes(needle) ||
          rec.inspection_team.toLowerCase().includes(needle) ||
          rec.notice_of_fsi.toLowerCase().includes(needle) ||
          rec.mobile_number.toLowerCase().includes(needle) ||
          rec.address.toLowerCase().includes(needle) ||
          rec.occupancy_type.toLowerCase().includes(needle);
        if (!hit) return false;
      }
      if (bucket && bucket !== "ALL") {
        if (
          (bucket === "EXPIRING_30D" || bucket === "EXPIRINGSOON30D") &&
          rec.expiry_bucket !== "ExpiringSoon30d"
        )
          return false;
        if (bucket === "OVERDUE" && rec.expiry_bucket !== "Overdue")
          return false;
        if (bucket === "VALID" && rec.expiry_bucket !== "Valid") return false;
        if (
          (bucket === "PENDING_FSIC" || bucket === "PENDINGFSIC") &&
          rec.expiry_bucket !== "PendingFsic"
        )
          return false;
      }
      return true;
    });
}

export function renew_client(db, id, input, todayStr) {
  const existing = get_client_by_id(db, id, todayStr);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO renewal_history (
      client_id, io_date_issued, notice_of_fsi, inspection_team,
      fsic_number, fsic_date_issued, expiration_date, archived_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    existing.id,
    existing.io_date_issued,
    existing.notice_of_fsi,
    existing.inspection_team,
    existing.fsic_number,
    existing.fsic_date_issued,
    existing.expiration_date,
    now
  );

  const newExp = resolveExpirationDate(
    input.fsic_date_issued,
    input.expiration_date
  );

  db.prepare(
    `UPDATE clients SET
      io_date_issued = ?, notice_of_fsi = ?, inspection_team = ?,
      fsic_number = ?, fsic_date_issued = ?, expiration_date = ?,
      reminder_status = 'PENDING', updated_at = ?
     WHERE id = ?`
  ).run(
    input.io_date_issued.trim(),
    input.notice_of_fsi.trim(),
    input.inspection_team.trim(),
    input.fsic_number.trim(),
    input.fsic_date_issued.trim(),
    newExp,
    now,
    id
  );

  return get_client_by_id(db, id, todayStr);
}

export function get_renewal_history(db, clientId) {
  return db
    .prepare(
      `SELECT id, client_id, io_date_issued, notice_of_fsi, inspection_team,
              fsic_number, fsic_date_issued, expiration_date, archived_at
       FROM renewal_history
       WHERE client_id = ?
       ORDER BY archived_at DESC, id DESC`
    )
    .all(clientId);
}

export function seed_demo_clients(db, todayStr) {
  const demo = [
    {
      record_number: "#041",
      id_number: "ID-2025-881",
      business_name: "Metro Hardware Corp.",
      owner_name: "Roberto Lim",
      mobile_number: "09185550199",
      address: "142 Rizal Ave., Brgy. Poblacion",
      occupancy_type: "Mercantile",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-12-08",
      notice_of_fsi: "Comply-FSI",
      inspection_team: "FO2 Dizon / FO1 Ramos",
      fsic_number: "FSIC-25-0218",
      fsic_date_issued: "2025-12-12",
      expiration_date: null,
      notes: "Main hardware warehouse on Rizal Ave.",
    },
    {
      record_number: "#042",
      id_number: "ID-2025-845",
      business_name: "Golden Bakehouse & Cafe",
      owner_name: "Maria Santos",
      mobile_number: "09175550142",
      address: "88 Mabini St., Commercial District",
      occupancy_type: "Mercantile",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-11-25",
      notice_of_fsi: "Passed",
      inspection_team: "SFO1 Bautista",
      fsic_number: "FSIC-25-0192",
      fsic_date_issued: "2025-11-30",
      expiration_date: null,
      notes: "2nd floor commercial kitchen.",
    },
    {
      record_number: "#043",
      id_number: "ID-2025-902",
      business_name: "St. Jude Community Pharmacy",
      owner_name: "Angela Cruz",
      mobile_number: "09985550110",
      address: "19 Bonifacio Blvd., Centro",
      occupancy_type: "Business",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-12-20",
      notice_of_fsi: "Passed",
      inspection_team: "FO3 Mendoza / FO1 Aquino",
      fsic_number: "FSIC-25-0244",
      fsic_date_issued: "2025-12-24",
      expiration_date: null,
      notes: "Entered 1-month renewal window.",
    },
    {
      record_number: "#044",
      id_number: "ID-2025-712",
      business_name: "Red Dragon Auto Supply",
      owner_name: "Carlos Tan",
      mobile_number: "09195550331",
      address: "305 National Highway, Zone 4",
      occupancy_type: "Storage",
      certificate_type: "FSIC_OCCUPANCY",
      io_date_issued: "2025-11-10",
      notice_of_fsi: "Notice to Comply",
      inspection_team: "FO2 Dizon",
      fsic_number: "FSIC-25-0155",
      fsic_date_issued: "2025-11-15",
      expiration_date: null,
      notes: "Overdue renewal inspection.",
    },
    {
      record_number: "#045",
      id_number: "ID-2026-104",
      business_name: "Sunrise Cold Storage Inc.",
      owner_name: "Elena Gomez",
      mobile_number: "09175550821",
      address: "Lot 14 Industrial Park Rd.",
      occupancy_type: "Storage",
      certificate_type: "FSEC",
      io_date_issued: "2026-04-11",
      notice_of_fsi: "Passed",
      inspection_team: "SFO1 Bautista",
      fsic_number: "FSIC-26-0089",
      fsic_date_issued: "2026-04-15",
      expiration_date: null,
      notes: "Active certificate.",
    },
  ];
  for (const item of demo) {
    create_client(db, item, todayStr);
  }
  return demo.length;
}
