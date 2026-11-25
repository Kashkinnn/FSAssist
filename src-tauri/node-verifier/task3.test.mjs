import test from "node:test";
import assert from "node:assert/strict";
import { initMemoryDb } from "./db.mjs";
import {
  VENDOR_DEFAULT_SECRET_KEY,
  get_or_create_install_id,
  mint_license_key,
  activate_license_key,
  get_subscription_status,
  require_pro_license,
} from "./license.mjs";

test("Ed25519 license activation, station install_id binding, tamper rejection, and clock rollback guard (Review Focus #3)", () => {
  const db = initMemoryDb();
  const nowIso = "2026-11-25T10:00:00Z";
  const installId = get_or_create_install_id(db);
  assert.ok(installId.startsWith("STN-"));

  // Key bound to a different station install_id must fail
  const wrongStationKey = mint_license_key(
    {
      station: "Other Station",
      install_id: "STN-0000-0000",
      tier: "PRO",
      issued_at: "2026-11-25",
      expires_at: "2026-12-25",
    },
    VENDOR_DEFAULT_SECRET_KEY
  );
  assert.throws(() => activate_license_key(db, wrongStationKey, nowIso), /Installation ID mismatch/);

  // Tampered payload with original signature must fail Ed25519 check
  const validKey = mint_license_key(
    {
      station: "BFP Central Fire Station",
      install_id: installId,
      tier: "PRO",
      issued_at: "2026-11-25",
      expires_at: "2026-12-25",
    },
    VENDOR_DEFAULT_SECRET_KEY
  );
  const tamperedKey = validKey.slice(0, -4) + "AAAA";
  assert.throws(() => activate_license_key(db, tamperedKey, nowIso), /signature|Invalid/i);

  // Valid key bound to this station's install_id succeeds
  const status = activate_license_key(db, validKey, nowIso);
  assert.equal(status.is_pro_active, true);
  assert.equal(status.status_state, "ProActive");
  assert.equal(status.station_name, "BFP Central Fire Station");
  assert.equal(status.days_remaining, 30);

  // Review Focus #3: Rolling clock back by 5 days (>24h) triggers ClockTampered and blocks require_pro_license
  const rolledBackIso = "2026-11-20T10:00:00Z";
  const tamperedStatus = get_subscription_status(db, rolledBackIso);
  assert.equal(tamperedStatus.is_pro_active, false);
  assert.equal(tamperedStatus.status_state, "ClockTampered");
  assert.throws(() => require_pro_license(db, rolledBackIso), /clock rollback/i);
});
