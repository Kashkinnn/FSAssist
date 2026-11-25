#!/usr/bin/env node
import {
  VENDOR_DEFAULT_SECRET_KEY,
  mint_license_key,
} from "../../src-tauri/node-verifier/license.mjs";

const args = process.argv.slice(2);
let station = "BFP Central Fire Station";
let install_id = "*";
let days = 30;
let expires_at = null;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--station" && args[i + 1]) {
    station = args[++i];
  } else if (args[i] === "--install-id" && args[i + 1]) {
    install_id = args[++i];
  } else if (args[i] === "--days" && args[i + 1]) {
    days = Number(args[++i]) || 30;
  } else if (args[i] === "--expires-at" && args[i + 1]) {
    expires_at = args[++i];
  }
}

const now = new Date();
const issued_at = now.toISOString().slice(0, 10);
if (!expires_at) {
  const exp = new Date(now.getTime() + days * 86400000);
  expires_at = exp.toISOString().slice(0, 10);
}

const token = mint_license_key(
  {
    station,
    install_id,
    tier: "PRO",
    issued_at,
    expires_at,
  },
  VENDOR_DEFAULT_SECRET_KEY
);

console.log(token);
