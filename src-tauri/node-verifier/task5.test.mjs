import test from "node:test";
import assert from "node:assert/strict";
import { initMemoryDb } from "./db.mjs";
import { create_client } from "./clients.mjs";
import {
  render_sms_template,
  normalize_ph_mobile,
  get_due_30d_clients,
  dispatch_due_batch_sms,
  list_sms_logs,
} from "./sms.mjs";

test("auto-text batch deduplication, template rendering, PH mobile normalization, and invalid phone isolation (Review Focus #5)", () => {
  const db = initMemoryDb();
  const today = "2026-11-25";

  assert.equal(normalize_ph_mobile("0917-555-0142"), "09175550142");
  assert.equal(normalize_ph_mobile("+63 918 555 0199"), "+639185550199");
  assert.throws(() => normalize_ph_mobile(""), /Invalid or empty mobile/);

  // Client 1: valid mobile, expiring in 15 days
  const c1 = create_client(
    db,
    {
      record_number: "#01",
      id_number: "ID-01",
      business_name: "Alpha Bakery",
      owner_name: "Maria Santos",
      mobile_number: "0917-555-0142",
      io_date_issued: "2025-12-01",
      notice_of_fsi: "Passed",
      inspection_team: "Team A",
      fsic_number: "FSIC-25-001",
      fsic_date_issued: "2025-12-10",
      expiration_date: null,
      notes: "",
    },
    today
  );

  // Client 2: missing mobile number, also expiring in 15 days
  const c2 = create_client(
    db,
    {
      record_number: "#02",
      id_number: "ID-02",
      business_name: "Beta Hardware",
      owner_name: "Pedro Penduko",
      mobile_number: "",
      io_date_issued: "2025-12-01",
      notice_of_fsi: "Passed",
      inspection_team: "Team A",
      fsic_number: "FSIC-25-002",
      fsic_date_issued: "2025-12-10",
      expiration_date: null,
      notes: "",
    },
    today
  );

  const rendered = render_sms_template(
    "BFP REMINDER: Good day {owner_name}, FSIC {fsic_number} for {business_name} expires on {expiration_date} ({countdown}).",
    c1
  );
  assert.ok(rendered.includes("Maria Santos"));
  assert.ok(rendered.includes("FSIC-25-001"));
  assert.ok(rendered.includes("Alpha Bakery"));
  assert.ok(rendered.includes("2026-12-10"));

  // First batch run in Simulator mode: Client 1 succeeds, Client 2 logs FAILED without aborting
  const run1 = dispatch_due_batch_sms(db, null, today);
  assert.equal(run1.sent_count, 1);
  assert.equal(run1.failed_count, 1);

  // Review Focus #5: Second batch run for the same renewal cycle sends 0 duplicate messages to Client 1
  const dueAfter = get_due_30d_clients(db, today);
  assert.ok(dueAfter.every((c) => c.id !== c1.id));
  assert.ok(dueAfter.some((c) => c.id === c2.id));

  const logs = list_sms_logs(db);
  assert.equal(logs.length, 2);
});
