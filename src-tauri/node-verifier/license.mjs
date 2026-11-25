import crypto from "node:crypto";
import { getAppState, setAppState } from "./db.mjs";

// Exact same 32-byte seed as VENDOR_DEFAULT_SECRET_KEY in src-tauri/src/license.rs
export const VENDOR_DEFAULT_SECRET_KEY = Buffer.from([
  0x46, 0x53, 0x41, 0x53, 0x53, 0x49, 0x53, 0x54, 0x2d, 0x42, 0x46, 0x50, 0x2d,
  0x56, 0x45, 0x4e, 0x44, 0x4f, 0x52, 0x2d, 0x4b, 0x45, 0x59, 0x2d, 0x32, 0x30,
  0x32, 0x36, 0x2d, 0x53, 0x45, 0x43,
]);

// RFC 8410 PKCS#8 DER prefix for a 32-byte Ed25519 private key seed
const ED25519_PKCS8_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex"
);

function createPrivateKeyFromSeed(seedBytes) {
  const der = Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(seedBytes)]);
  return crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

export function get_or_create_install_id(db) {
  const existing = getAppState(db, "install_id");
  if (existing && existing.trim()) {
    return existing.trim();
  }
  const hex = crypto.randomUUID().replace(/-/g, "").toUpperCase();
  const id = `STN-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
  setAppState(db, "install_id", id);
  return id;
}

export function mint_license_key(
  payload,
  secretKeyBytes = VENDOR_DEFAULT_SECRET_KEY
) {
  const privKey = createPrivateKeyFromSeed(secretKeyBytes);
  const canonical = {
    station: payload.station,
    install_id: payload.install_id,
    tier: payload.tier || "PRO",
    issued_at: payload.issued_at,
    expires_at: payload.expires_at,
  };
  const payloadB64 = Buffer.from(JSON.stringify(canonical), "utf8").toString(
    "base64url"
  );
  const sig = crypto.sign(null, Buffer.from(payloadB64, "utf8"), privKey);
  const sigB64 = sig.toString("base64url");
  return `FSA-PRO-${payloadB64}.${sigB64}`;
}

export function verify_license_token(
  keyStr,
  expectedInstallId,
  secretKeyBytes = VENDOR_DEFAULT_SECRET_KEY
) {
  const trimmed = (keyStr || "").trim();
  if (!trimmed.startsWith("FSA-PRO-")) {
    throw new Error("License key must start with FSA-PRO-");
  }
  const body = trimmed.slice("FSA-PRO-".length);
  const dotIdx = body.indexOf(".");
  if (dotIdx === -1) {
    throw new Error("Malformed license key format");
  }
  const payloadB64 = body.slice(0, dotIdx);
  const sigB64 = body.slice(dotIdx + 1);

  const sigBytes = Buffer.from(sigB64, "base64url");
  if (sigBytes.length !== 64) {
    throw new Error("Invalid Ed25519 signature length");
  }

  const privKey = createPrivateKeyFromSeed(secretKeyBytes);
  const pubKey = crypto.createPublicKey(privKey);
  const valid = crypto.verify(
    null,
    Buffer.from(payloadB64, "utf8"),
    pubKey,
    sigBytes
  );
  if (!valid) {
    throw new Error("Invalid license signature");
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid license payload JSON");
  }

  if (
    payload.install_id !== "*" &&
    payload.install_id !== expectedInstallId
  ) {
    throw new Error(
      `Installation ID mismatch: key is bound to ${payload.install_id}, this station is ${expectedInstallId}`
    );
  }

  return payload;
}

function checkAndUpdateMonotonicClock(db, nowIso) {
  const nowMs = new Date(nowIso).getTime();
  const maxStr = getAppState(db, "max_seen_utc");
  if (maxStr) {
    const maxMs = new Date(maxStr).getTime();
    if (!Number.isNaN(maxMs)) {
      if (nowMs + 24 * 3600 * 1000 < maxMs) {
        return false;
      }
      if (nowMs > maxMs) {
        setAppState(db, "max_seen_utc", nowIso, nowIso);
      }
      return true;
    }
  }
  setAppState(db, "max_seen_utc", nowIso, nowIso);
  return true;
}

export function activate_license_key(
  db,
  keyStr,
  nowIso = new Date().toISOString()
) {
  const installId = get_or_create_install_id(db);
  const payload = verify_license_token(keyStr, installId);
  setAppState(db, "license_key", keyStr.trim(), nowIso);
  setAppState(db, "station_name", payload.station, nowIso);
  setAppState(db, "max_seen_utc", nowIso, nowIso);
  return get_subscription_status(db, nowIso);
}

export function get_subscription_status(db, nowIso = new Date().toISOString()) {
  const installId = get_or_create_install_id(db);
  const stationName =
    getAppState(db, "station_name") || "BFP Local Fire Station";

  if (!checkAndUpdateMonotonicClock(db, nowIso)) {
    return {
      tier: "FREE",
      is_pro_active: false,
      station_name: stationName,
      install_id: installId,
      expires_at: null,
      days_remaining: null,
      status_state: "ClockTampered",
      message:
        "System clock rollback detected (>24h). Restore accurate system date/time or activate a fresh license key.",
    };
  }

  const storedKey = getAppState(db, "license_key");
  if (!storedKey) {
    return {
      tier: "FREE",
      is_pro_active: false,
      station_name: stationName,
      install_id: installId,
      expires_at: null,
      days_remaining: null,
      status_state: "Free",
      message:
        "Free Base Tier — Activate a monthly Pro key to unlock Auto-Texting & BFP Report Exports.",
    };
  }

  let payload;
  try {
    payload = verify_license_token(storedKey, installId);
  } catch {
    return {
      tier: "FREE",
      is_pro_active: false,
      station_name: stationName,
      install_id: installId,
      expires_at: null,
      days_remaining: null,
      status_state: "InvalidKey",
      message: "Stored license key is invalid for this station.",
    };
  }

  const todayDateStr = nowIso.slice(0, 10);
  const expMs = new Date(`${payload.expires_at}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayDateStr}T00:00:00Z`).getTime();
  const daysRemaining = Math.round((expMs - todayMs) / 86400000);

  if (daysRemaining < 0) {
    return {
      tier: "FREE",
      is_pro_active: false,
      station_name: payload.station,
      install_id: installId,
      expires_at: payload.expires_at,
      days_remaining: daysRemaining,
      status_state: "Expired",
      message: `Pro subscription expired ${Math.abs(daysRemaining)} days ago.`,
    };
  }

  return {
    tier: "PRO",
    is_pro_active: true,
    station_name: payload.station,
    install_id: installId,
    expires_at: payload.expires_at,
    days_remaining: daysRemaining,
    status_state: "ProActive",
    message: `Pro Monthly Active (${daysRemaining} days remaining)`,
  };
}

export function require_pro_license(db, nowIso = new Date().toISOString()) {
  const status = get_subscription_status(db, nowIso);
  if (!status.is_pro_active) {
    throw new Error(`PRO subscription required: ${status.message}`);
  }
  return status;
}
