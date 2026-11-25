-- FSAssist Initial SQLite Schema (0001_init.sql)

CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    record_number TEXT NOT NULL,
    id_number TEXT NOT NULL,
    business_name TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    mobile_number TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    occupancy_type TEXT NOT NULL DEFAULT 'Business',
    certificate_type TEXT NOT NULL DEFAULT 'FSIC_BUSINESS',
    io_date_issued TEXT,
    notice_of_fsi TEXT NOT NULL DEFAULT '',
    inspection_team TEXT NOT NULL DEFAULT '',
    fsic_number TEXT NOT NULL DEFAULT '',
    fsic_date_issued TEXT,
    expiration_date TEXT,
    reminder_status TEXT NOT NULL DEFAULT 'PENDING',
    last_reminded_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clients_id_number ON clients(id_number);
CREATE INDEX IF NOT EXISTS idx_clients_business_name ON clients(business_name);
CREATE INDEX IF NOT EXISTS idx_clients_owner_name ON clients(owner_name);
CREATE INDEX IF NOT EXISTS idx_clients_fsic_number ON clients(fsic_number);
CREATE INDEX IF NOT EXISTS idx_clients_expiration_date ON clients(expiration_date);
CREATE INDEX IF NOT EXISTS idx_clients_certificate_type ON clients(certificate_type);

CREATE TABLE IF NOT EXISTS renewal_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    io_date_issued TEXT,
    notice_of_fsi TEXT NOT NULL DEFAULT '',
    inspection_team TEXT NOT NULL DEFAULT '',
    fsic_number TEXT NOT NULL DEFAULT '',
    fsic_date_issued TEXT,
    expiration_date TEXT,
    archived_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_renewal_history_client_id ON renewal_history(client_id);

CREATE TABLE IF NOT EXISTS sms_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    recipient_number TEXT NOT NULL,
    message_body TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    transport_used TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT NOT NULL DEFAULT '',
    sent_at TEXT NOT NULL,
    cycle_expiration_date TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sms_logs_dedup
    ON sms_logs(client_id, cycle_expiration_date, trigger_type, status);

CREATE TABLE IF NOT EXISTS app_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_type TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_label TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

