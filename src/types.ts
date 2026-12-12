export type ExpiryBucket =
  | "PendingFsic"
  | "Overdue"
  | "ExpiringSoon30d"
  | "Valid";

export type ReminderStatus =
  | "PENDING"
  | "SENT_30D"
  | "MANUAL_SENT"
  | "RENEWED";

export const OCCUPANCY_TYPES = [
  "Assembly",
  "Educational",
  "Daycare",
  "Health Care",
  "Residential Board and Care",
  "Detention and Correctional",
  "Residential",
  "Mercantile",
  "Business",
  "Industrial",
  "Storage",
  "Mixed Occupancy",
  "Special Structure",
] as const;

export type OccupancyType = (typeof OCCUPANCY_TYPES)[number] | string;

export type CertificateType =
  | "FSIC_BUSINESS"
  | "FSIC_OCCUPANCY"
  | "FSEC"
  | string;

export interface ClientRecord {
  id: number;
  record_number: string;
  id_number: string;
  business_name: string;
  owner_name: string;
  mobile_number: string;
  address?: string;
  occupancy_type?: OccupancyType;
  certificate_type?: CertificateType;
  io_date_issued: string | null;
  notice_of_fsi: string;
  inspection_team: string;
  fsic_number: string;
  fsic_date_issued: string | null;
  expiration_date: string | null;
  reminder_status: ReminderStatus | string;
  last_reminded_at: string | null;
  notes: string;
  days_left: number | null;
  countdown_badge: string;
  expiry_bucket: ExpiryBucket;
  created_at: string;
  updated_at: string;
}

export interface ClientInput {
  record_number: string;
  id_number: string;
  business_name: string;
  owner_name: string;
  mobile_number: string;
  address?: string;
  occupancy_type?: OccupancyType;
  certificate_type?: CertificateType;
  io_date_issued: string | null;
  notice_of_fsi: string;
  inspection_team: string;
  fsic_number: string;
  fsic_date_issued: string | null;
  expiration_date: string | null;
  notes: string;
}

export interface RenewClientInput {
  io_date_issued: string;
  notice_of_fsi: string;
  inspection_team: string;
  fsic_number: string;
  fsic_date_issued: string;
  expiration_date: string | null;
}

export interface RenewalHistoryEntry {
  id: number;
  client_id: number;
  io_date_issued: string | null;
  notice_of_fsi: string;
  inspection_team: string;
  fsic_number: string;
  fsic_date_issued: string | null;
  expiration_date: string | null;
  archived_at: string;
}

export interface ClientFilter {
  search?: string;
  bucket?: string;
  certificate_type?: string;
}

export type LicenseState =
  | "Free"
  | "ProActive"
  | "Expired"
  | "ClockTampered"
  | "InvalidKey";

export interface SubscriptionStatus {
  tier: "FREE" | "PRO";
  is_pro_active: boolean;
  trial_used: boolean;
  station_name: string;
  install_id: string;
  expires_at: string | null;
  days_remaining: number | null;
  status_state: LicenseState;
  message: string;
}

export type SmsTransportMode =
  | "Simulator"
  | "AndroidHttpBridge"
  | "AndroidAdb"
  | "GsmSerial";

export interface SmsConfig {
  mode: SmsTransportMode;
  auto_send_enabled: boolean;
  template: string;
  android_bridge_url: string;
  android_bridge_token: string;
  gsm_port: string;
  gsm_baud: number;
  throttle_ms: number;
}

export interface SmsLogEntry {
  id: number;
  client_id: number;
  recipient_number: string;
  message_body: string;
  trigger_type: string;
  transport_used: string;
  status: "SENT" | "FAILED";
  error_message: string;
  sent_at: string;
  cycle_expiration_date: string;
}

export interface BatchSmsResult {
  total_queued: number;
  sent_count: number;
  skipped_already_sent: number;
  failed_count: number;
  logs: SmsLogEntry[];
}

export interface ColumnMapping {
  record_number: number | null;
  id_number: number | null;
  business_name: number | null;
  owner_name: number | null;
  mobile_number: number | null;
  address?: number | null;
  occupancy_type?: number | null;
  io_date_issued: number | null;
  notice_of_fsi: number | null;
  inspection_team: number | null;
  fsic_number: number | null;
  fsic_date_issued: number | null;
  expiration_date: number | null;
  notes?: number | null;
}

export interface StationExportMeta {
  province: string;
  municipality: string;
}

export type DuplicateStrategy =
  | "UpdateExisting"
  | "SkipDuplicates"
  | "ImportAsNew";

export interface ImportPreview {
  headers: string[];
  suggested_mapping: ColumnMapping;
  sample_rows: string[][];
  total_rows: number;
}

export interface ImportSummary {
  imported_new: number;
  updated_existing: number;
  skipped_duplicates: number;
  errors: string[];
}

export interface AuditLogEntry {
  id: number;
  action_type: string;
  entity_type: string;
  entity_label: string;
  details: string;
  created_at: string;
}

export interface AdminProfile {
  display_name: string;
  username: string;
  email: string;
  mobile_number: string;
  masked_email: string;
  masked_mobile: string;
}

export interface AuthStatus {
  has_admin: boolean;
  is_authenticated: boolean;
  admin: AdminProfile | null;
  smtp_configured: boolean;
  sms_hardware_ready: boolean;
}

export interface SmtpConfig {
  host: string;
  port: number;
  username: string;
  from_name: string;
  has_password: boolean;
}

export interface SmtpConfigInput {
  host: string;
  port: number;
  username: string;
  app_password: string;
  from_name: string;
}

export interface RegisterAdminInput {
  display_name: string;
  username: string;
  email: string;
  mobile_number: string;
  password: string;
  smtp?: SmtpConfigInput | null;
}

export interface RegisterAdminResult {
  status: AuthStatus;
  recovery_key: string;
}

export interface UpdateAdminProfileInput {
  display_name: string;
  username: string;
  email: string;
  mobile_number: string;
}

export interface ExportSaveResult {
  cancelled: boolean;
  count: number;
  path: string | null;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_title: string;
  release_notes: string;
  published_at: string;
  asset_name: string | null;
  asset_url: string | null;
  asset_size: number | null;
  checksum_url: string | null;
  html_url: string;
}

export interface UpdateProgressPayload {
  downloaded_bytes: number;
  total_bytes: number | null;
  percent: number | null;
}


