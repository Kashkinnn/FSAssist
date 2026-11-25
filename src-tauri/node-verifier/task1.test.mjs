import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { compute_expiration_date, calculate_countdown_badge } from "./countdown.mjs";

test("compute_expiration_date standard and leap year (Review Focus #1)", () => {
  assert.equal(compute_expiration_date("2025-12-12"), "2026-12-12");
  assert.equal(compute_expiration_date("2024-02-29"), "2025-02-28");
  assert.equal(compute_expiration_date(null), null);
  assert.equal(compute_expiration_date("   "), null);
});

test("calculate_countdown_badge buckets and labels", () => {
  const today = "2026-11-25";

  const d30 = calculate_countdown_badge("2026-12-25", today);
  assert.equal(d30.days_left, 30);
  assert.equal(d30.badge_text, "1 month left (30d)");
  assert.equal(d30.bucket, "ExpiringSoon30d");

  const d17 = calculate_countdown_badge("2026-12-12", today);
  assert.equal(d17.days_left, 17);
  assert.equal(d17.badge_text, "2 weeks, 3 days left");
  assert.equal(d17.bucket, "ExpiringSoon30d");

  const d5 = calculate_countdown_badge("2026-11-30", today);
  assert.equal(d5.badge_text, "5 days left");
  assert.equal(d5.bucket, "ExpiringSoon30d");

  const d0 = calculate_countdown_badge("2026-11-25", today);
  assert.equal(d0.badge_text, "Expires today");
  assert.equal(d0.bucket, "ExpiringSoon30d");

  const overdue = calculate_countdown_badge("2026-11-21", today);
  assert.equal(overdue.days_left, -4);
  assert.equal(overdue.badge_text, "Overdue by 4 days");
  assert.equal(overdue.bucket, "Overdue");

  const valid = calculate_countdown_badge("2027-04-15", today);
  assert.equal(valid.bucket, "Valid");

  const pending = calculate_countdown_badge(null, today);
  assert.equal(pending.bucket, "PendingFsic");
  assert.equal(pending.badge_text, "Pending FSIC");
});

test("0001_init.sql migration creates clients, renewal_history, sms_logs, and app_state tables in SQLite", () => {
  const db = new DatabaseSync(":memory:");
  const sql = fs.readFileSync(
    path.resolve("src-tauri/migrations/0001_init.sql"),
    "utf8"
  );
  db.exec(sql);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((r) => r.name);
  assert.ok(tables.includes("clients"));
  assert.ok(tables.includes("renewal_history"));
  assert.ok(tables.includes("sms_logs"));
  assert.ok(tables.includes("app_state"));
});

test("test_tauri_entrypoint_and_command_registration", () => {
  const libRs = fs.readFileSync(path.resolve("src-tauri/src/lib.rs"), "utf8");
  const mainRs = fs.readFileSync(path.resolve("src-tauri/src/main.rs"), "utf8");
  assert.ok(libRs.includes("tauri::Builder::default()"));
  assert.ok(libRs.includes("tauri::generate_handler!["));
  assert.ok(libRs.includes("commands::cmd_list_clients"));
  assert.ok(libRs.includes("commands::cmd_send_batch_sms"));
  assert.ok(libRs.includes("commands::cmd_activate_license_key"));
  assert.ok(mainRs.includes("fsassist_lib::run()"));
});

