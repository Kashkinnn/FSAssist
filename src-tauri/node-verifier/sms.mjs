import { get_client_by_id, list_clients } from "./clients.mjs";
import { getAppState, setAppState } from "./db.mjs";

export const DEFAULT_SMS_TEMPLATE =
  "BFP REMINDER: Good day {owner_name}, your Fire Safety Inspection Certificate ({fsic_number}) for {business_name} will expire on {expiration_date} ({countdown}). Please visit the Fire Station to process your renewal. Thank you.";

export function get_sms_config(db) {
  const raw = getAppState(db, "sms_config");
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // fall through
    }
  }
  return {
    mode: "Simulator",
    auto_send_enabled: false,
    template: DEFAULT_SMS_TEMPLATE,
    android_bridge_url: "http://192.168.1.50:8082/message",
    android_bridge_token: "",
    gsm_port: "/dev/ttyUSB0",
    gsm_baud: 115200,
    throttle_ms: 5000,
  };
}

export function save_sms_config(db, cfg) {
  setAppState(db, "sms_config", JSON.stringify(cfg));
  return cfg;
}

export function render_sms_template(template, client) {
  return String(template || DEFAULT_SMS_TEMPLATE)
    .replaceAll("{owner_name}", client.owner_name || "")
    .replaceAll("{business_name}", client.business_name || "")
    .replaceAll("{fsic_number}", client.fsic_number || "N/A")
    .replaceAll("{expiration_date}", client.expiration_date || "N/A")
    .replaceAll("{countdown}", client.countdown_badge || "")
    .replaceAll("{id_number}", client.id_number || "");
}

export function normalize_ph_mobile(raw) {
  const cleaned = String(raw || "").replace(/[^0-9+]/g, "");
  if (cleaned.startsWith("09") && cleaned.length === 11) {
    return cleaned;
  }
  if (cleaned.startsWith("+639") && cleaned.length === 13) {
    return cleaned;
  }
  if (cleaned.startsWith("639") && cleaned.length === 12) {
    return `+${cleaned}`;
  }
  throw new Error(`Invalid or empty mobile number: '${raw}'`);
}

function hasAlreadySentForCycle(db, clientId, cycleExpirationDate) {
  const row = db
    .prepare(
      `SELECT id FROM sms_logs
       WHERE client_id = ? AND cycle_expiration_date = ? AND status = 'SENT'
       LIMIT 1`
    )
    .get(clientId, cycleExpirationDate || "");
  return Boolean(row);
}

export function get_due_30d_clients(db, todayStr) {
  const expiring = list_clients(db, { bucket: "EXPIRING_30D" }, todayStr);
  return expiring.filter((client) => {
    const cycleExp = client.expiration_date || "";
    if (
      client.reminder_status === "SENT_30D" ||
      hasAlreadySentForCycle(db, client.id, cycleExp)
    ) {
      return false;
    }
    return true;
  });
}

export function dispatch_single_sms(
  db,
  clientId,
  customMessage = null,
  triggerType = "MANUAL",
  todayStr
) {
  const client = get_client_by_id(db, clientId, todayStr);
  const cfg = get_sms_config(db);
  const messageBody =
    customMessage || render_sms_template(cfg.template, client);
  const cycleExp = client.expiration_date || "";
  const now = new Date().toISOString();
  const transportUsed = String(cfg.mode || "Simulator").toUpperCase();

  let status = "SENT";
  let errorMessage = "";
  let normalizedNumber = client.mobile_number || "";

  try {
    normalizedNumber = normalize_ph_mobile(client.mobile_number);
  } catch (err) {
    status = "FAILED";
    errorMessage = err.message;
  }

  const res = db
    .prepare(
      `INSERT INTO sms_logs (
        client_id, recipient_number, message_body, trigger_type,
        transport_used, status, error_message, sent_at, cycle_expiration_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      client.id,
      normalizedNumber,
      messageBody,
      triggerType,
      transportUsed,
      status,
      errorMessage,
      now,
      cycleExp
    );

  if (status === "SENT") {
    const nextReminderStatus =
      client.expiry_bucket === "ExpiringSoon30d" ||
      triggerType === "AUTO_30D" ||
      triggerType === "BATCH"
        ? "SENT_30D"
        : "MANUAL_SENT";
    db.prepare(
      `UPDATE clients SET reminder_status = ?, last_reminded_at = ?, updated_at = ? WHERE id = ?`
    ).run(nextReminderStatus, now, now, client.id);
  }

  return db
    .prepare("SELECT * FROM sms_logs WHERE id = ?")
    .get(Number(res.lastInsertRowid));
}

export function dispatch_due_batch_sms(db, clientIds = null, todayStr) {
  const dueClients = get_due_30d_clients(db, todayStr);
  const targets = Array.isArray(clientIds)
    ? dueClients.filter((c) => clientIds.includes(c.id))
    : dueClients;

  const result = {
    total_queued: targets.length,
    sent_count: 0,
    skipped_already_sent: 0,
    failed_count: 0,
    logs: [],
  };

  for (const client of targets) {
    const cycleExp = client.expiration_date || "";
    if (hasAlreadySentForCycle(db, client.id, cycleExp)) {
      result.skipped_already_sent += 1;
      continue;
    }
    const log = dispatch_single_sms(db, client.id, null, "AUTO_30D", todayStr);
    if (log.status === "SENT") {
      result.sent_count += 1;
    } else {
      result.failed_count += 1;
    }
    result.logs.push(log);
  }

  return result;
}

export function list_sms_logs(db) {
  return db
    .prepare("SELECT * FROM sms_logs ORDER BY sent_at DESC, id DESC LIMIT 200")
    .all();
}
