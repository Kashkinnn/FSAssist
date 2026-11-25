use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Duration, Utc};
use ed25519_dalek::{Signature, Signer, SigningKey};
use serde::Serialize;
use std::env;

const VENDOR_DEFAULT_SECRET_KEY: [u8; 32] = [
    0x46, 0x53, 0x41, 0x53, 0x53, 0x49, 0x53, 0x54, 0x2d, 0x42, 0x46, 0x50, 0x2d, 0x56, 0x45, 0x4e,
    0x44, 0x4f, 0x52, 0x2d, 0x4b, 0x45, 0x59, 0x2d, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x53, 0x45, 0x43,
];

#[derive(Serialize)]
struct LicensePayload {
    station: String,
    install_id: String,
    tier: String,
    issued_at: String,
    expires_at: String,
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut station = "BFP Central Fire Station".to_string();
    let mut install_id = "*".to_string();
    let mut days: i64 = 30;
    let mut expires_at_override: Option<String> = None;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--station" if i + 1 < args.len() => {
                station = args[i + 1].clone();
                i += 2;
            }
            "--install-id" if i + 1 < args.len() => {
                install_id = args[i + 1].clone();
                i += 2;
            }
            "--days" if i + 1 < args.len() => {
                days = args[i + 1].parse().unwrap_or(30);
                i += 2;
            }
            "--expires-at" if i + 1 < args.len() => {
                expires_at_override = Some(args[i + 1].clone());
                i += 2;
            }
            _ => i += 1,
        }
    }

    let today = Utc::now().date_naive();
    let issued_at = today.format("%Y-%m-%d").to_string();
    let expires_at = expires_at_override.unwrap_or_else(|| {
        (today + Duration::days(days))
            .format("%Y-%m-%d")
            .to_string()
    });

    let payload = LicensePayload {
        station,
        install_id,
        tier: "PRO".to_string(),
        issued_at,
        expires_at,
    };

    let signing_key = SigningKey::from_bytes(&VENDOR_DEFAULT_SECRET_KEY);
    let payload_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload).unwrap());
    let sig: Signature = signing_key.sign(payload_b64.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(sig.to_bytes());
    println!("FSA-PRO-{payload_b64}.{sig_b64}");
}
