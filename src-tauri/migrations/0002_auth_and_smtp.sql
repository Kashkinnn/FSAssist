-- FSAssist Station Admin Authentication & Password Reset Schema (0002_auth_and_smtp.sql)

CREATE TABLE IF NOT EXISTS station_admin (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    display_name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    mobile_number TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    recovery_key_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_challenges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reset_challenges_lookup
    ON password_reset_challenges(channel, used, id DESC);
