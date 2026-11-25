import test from "node:test";
import assert from "node:assert/strict";
import { initMemoryDb } from "./db.mjs";
import {
  create_client,
  update_client,
  delete_client,
  list_clients,
  renew_client,
  get_renewal_history,
  seed_demo_clients,
} from "./clients.mjs";

test("client CRUD, search/bucket filters, and renewal history archiving with reminder_status reset (Review Focus #2)", () => {
  const db = initMemoryDb();
  const today = "2026-11-25";

  const created = create_client(
    db,
    {
      record_number: "#041",
      id_number: "ID-2025-881",
      business_name: "Metro Hardware Corp.",
      owner_name: "Roberto Lim",
      mobile_number: "09185550199",
      io_date_issued: "2025-12-08",
      notice_of_fsi: "Comply-FSI",
      inspection_team: "FO2 Dizon / FO1 Ramos",
      fsic_number: "FSIC-25-0218",
      fsic_date_issued: "2025-12-12",
      expiration_date: null,
      address: "142 Rizal Ave., Brgy. Poblacion",
      occupancy_type: "Mercantile",
      certificate_type: "FSIC_BUSINESS",
      notes: "Staff note: 2 fire extinguishers inspected near main entrance.",
    },
    today
  );

  assert.equal(created.expiration_date, "2026-12-12");
  assert.equal(created.address, "142 Rizal Ave., Brgy. Poblacion");
  assert.equal(created.occupancy_type, "Mercantile");
  assert.equal(created.certificate_type, "FSIC_BUSINESS");
  assert.equal(
    created.notes,
    "Staff note: 2 fire extinguishers inspected near main entrance."
  );
  assert.equal(created.days_left, 17);
  assert.equal(created.expiry_bucket, "ExpiringSoon30d");

  // Search by inspector name and filter by EXPIRING_30D bucket
  const searched = list_clients(
    db,
    { search: "fo2 dizon", bucket: "EXPIRING_30D" },
    today
  );
  assert.equal(searched.length, 1);
  assert.equal(searched[0].id, created.id);

  // Simulate 30d SMS already sent for 2026 cycle
  db.prepare("UPDATE clients SET reminder_status = 'SENT_30D' WHERE id = ?").run(
    created.id
  );

  // Review Focus #2: Renewing archives old FSIC details and resets reminder_status to PENDING
  const renewed = renew_client(
    db,
    created.id,
    {
      io_date_issued: "2026-12-01",
      notice_of_fsi: "Passed",
      inspection_team: "SFO1 Bautista",
      fsic_number: "FSIC-26-0901",
      fsic_date_issued: "2026-12-12",
      expiration_date: null,
    },
    today
  );

  assert.equal(renewed.fsic_number, "FSIC-26-0901");
  assert.equal(renewed.expiration_date, "2027-12-12");
  assert.equal(renewed.reminder_status, "PENDING");
  assert.equal(renewed.expiry_bucket, "Valid");

  const history = get_renewal_history(db, created.id);
  assert.equal(history.length, 1);
  assert.equal(history[0].fsic_number, "FSIC-25-0218");
  assert.equal(history[0].expiration_date, "2026-12-12");

  // Update and delete
  const updated = update_client(
    db,
    created.id,
    {
      ...renewed,
      business_name: "Metro Hardware & Supply Corp.",
    },
    today
  );
  assert.equal(updated.business_name, "Metro Hardware & Supply Corp.");

  delete_client(db, created.id);
  assert.equal(list_clients(db, {}, today).length, 0);

  const seededCount = seed_demo_clients(db, today);
  assert.ok(seededCount >= 5);
});
