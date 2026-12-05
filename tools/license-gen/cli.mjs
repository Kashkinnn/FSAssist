#!/usr/bin/env node
import crypto from "node:crypto";

const VENDOR_DEFAULT_SECRET_KEY = Buffer.from([
  0x46, 0x53, 0x41, 0x53, 0x53, 0x49, 0x53, 0x54, 0x2d, 0x42, 0x46, 0x50, 0x2d,
  0x56, 0x45, 0x4e, 0x44, 0x4f, 0x52, 0x2d, 0x4b, 0x45, 0x59, 0x2d, 0x32, 0x30,
  0x32, 0x36, 0x2d, 0x53, 0x45, 0x43,
]);
const ED25519_PKCS8_PREFIX = Buffer.from(
  "302e020100300506032b657004220420",
  "hex"
);

const args = process.argv.slice(2);
let station = "BFP Central Fire Station";
let install_id = "*";
let days = 30;
let expires_at = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--station" && args[i + 1]) station = args[++i];
  else if (args[i] === "--install-id" && args[i + 1]) install_id = args[++i];
  else if (args[i] === "--days" && args[i + 1]) days = Number(args[++i]) || 30;
  else if (args[i] === "--expires-at" && args[i + 1]) expires_at = args[++i];
}

const now = new Date();
const issued_at = now.toISOString().slice(0, 10);
if (!expires_at) {
  expires_at = new Date(now.getTime() + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

const payload = { station, install_id, tier: "PRO", issued_at, expires_at };
const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
  "base64url"
);
const privKey = crypto.createPrivateKey({
  key: Buffer.concat([ED25519_PKCS8_PREFIX, VENDOR_DEFAULT_SECRET_KEY]),
  format: "der",
  type: "pkcs8",
});
const sigB64 = crypto
  .sign(null, Buffer.from(payloadB64, "utf8"), privKey)
  .toString("base64url");

console.log(`FSA-PRO-${payloadB64}.${sigB64}`);
