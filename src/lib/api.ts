import {
  AdminProfile,
  AuditLogEntry,
  AuthStatus,
  BatchSmsResult,
  ClientFilter,
  ClientInput,
  ClientRecord,
  ColumnMapping,
  DuplicateStrategy,
  ExportSaveResult,
  ExpiryBucket,
  ImportPreview,
  ImportSummary,
  RegisterAdminInput,
  RegisterAdminResult,
  RenewClientInput,
  RenewalHistoryEntry,
  SmsConfig,
  SmsLogEntry,
  SmtpConfig,
  SmtpConfigInput,
  StationExportMeta,
  SubscriptionStatus,
  UpdateAdminProfileInput,
  UpdateCheckResult,
} from "../types";

export const APP_VERSION = "0.2.0";
const DEFAULT_TODAY = "2026-11-25";

const DEFAULT_SMS_TEMPLATE =
  "BFP REMINDER: Good day {owner_name}, your Fire Safety Inspection Certificate ({fsic_number}) for {business_name} will expire on {expiration_date} ({countdown}). Please visit the Fire Station to process your renewal. Thank you.";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

async function tauriInvoke<T>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export function computeExpirationDate(
  fsicDateIssued: string | null | undefined
): string | null {
  if (!fsicDateIssued || !fsicDateIssued.trim()) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fsicDateIssued.trim());
  if (!m) return null;
  const year = Number(m[1]) + 1;
  const month = Number(m[2]);
  let day = Number(m[3]);
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  if (month === 2 && day === 29 && !isLeap) {
    day = 28;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function calculateCountdownBadge(
  expirationDate: string | null | undefined,
  todayStr: string = DEFAULT_TODAY
): { days_left: number | null; badge_text: string; bucket: ExpiryBucket } {
  if (!expirationDate || !expirationDate.trim()) {
    return {
      days_left: null,
      badge_text: "Pending FSIC",
      bucket: "PendingFsic",
    };
  }
  const expMs = new Date(`${expirationDate.trim()}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  if (Number.isNaN(expMs) || Number.isNaN(todayMs)) {
    return {
      days_left: null,
      badge_text: "Pending FSIC",
      bucket: "PendingFsic",
    };
  }
  const days = Math.round((expMs - todayMs) / 86400000);
  if (days < 0) {
    const abs = Math.abs(days);
    return {
      days_left: days,
      badge_text: abs === 1 ? "Overdue by 1 day" : `Overdue by ${abs} days`,
      bucket: "Overdue",
    };
  }
  if (days === 0) {
    return {
      days_left: 0,
      badge_text: "Expires today",
      bucket: "ExpiringSoon30d",
    };
  }
  if (days === 30) {
    return {
      days_left: 30,
      badge_text: "1 month left (30d)",
      bucket: "ExpiringSoon30d",
    };
  }
  if (days >= 14 && days <= 29) {
    const weeks = Math.floor(days / 7);
    const rem = days % 7;
    const badge_text =
      rem === 0
        ? `${weeks} weeks left`
        : rem === 1
          ? `${weeks} weeks, 1 day left`
          : `${weeks} weeks, ${rem} days left`;
    return { days_left: days, badge_text, bucket: "ExpiringSoon30d" };
  }
  if (days >= 7 && days <= 13) {
    const rem = days % 7;
    const badge_text =
      rem === 0
        ? "1 week left"
        : rem === 1
          ? "1 week, 1 day left"
          : `1 week, ${rem} days left`;
    return { days_left: days, badge_text, bucket: "ExpiringSoon30d" };
  }
  if (days >= 1 && days <= 6) {
    return {
      days_left: days,
      badge_text: days === 1 ? "1 day left" : `${days} days left`,
      bucket: "ExpiringSoon30d",
    };
  }
  const months = Math.floor(days / 30);
  const rem = days % 30;
  return {
    days_left: days,
    badge_text: `${months}m ${rem}d left`,
    bucket: "Valid",
  };
}

interface MockAdminAccount {
  display_name: string;
  username: string;
  email: string;
  mobile_number: string;
  password: string;
  recovery_key_normalized: string;
}

interface MockResetChallenge {
  channel: string;
  code: string;
  expires_at_ms: number;
  attempts: number;
  used: boolean;
}

interface MockStoredSmtp {
  host: string;
  port: number;
  username: string;
  app_password: string;
  from_name: string;
}

interface LocalStoreState {
  nextId: number;
  clients: ClientRecord[];
  history: RenewalHistoryEntry[];
  smsLogs: SmsLogEntry[];
  auditLogs: AuditLogEntry[];
  smsConfig: SmsConfig;
  subscription: SubscriptionStatus;
  stationLocation: string;
  stationProvince: string;
  stationMunicipality: string;
  admin: MockAdminAccount | null;
  isAuthenticated: boolean;
  smtp: MockStoredSmtp;
  challenges: MockResetChallenge[];
}

function maskEmail(email: string): string {
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "***";
  return `${local.slice(0, 2)}***@${domain}`;
}

function maskMobile(mobile: string): string {
  const digits = mobile.replace(/[^0-9+]/g, "");
  if (digits.length < 7) return "";
  return `${digits.slice(0, 4)}***${digits.slice(-4)}`;
}

function normalizeRecoveryKey(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase();
}

function generateMockRecoveryKey(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const seg = () =>
    Array.from({ length: 4 }, () =>
      chars[Math.floor(Math.random() * chars.length)]
    ).join("");
  return `FSA-REC-${seg()}-${seg()}-${seg()}`;
}

function buildInitialClients(): ClientRecord[] {
  const seeds: ClientInput[] = [
    {
      record_number: "#041",
      id_number: "ID-2025-881",
      business_name: "Metro Hardware Corp.",
      owner_name: "Roberto Lim",
      mobile_number: "09185550199",
      address: "142 Rizal Ave., Brgy. Poblacion",
      occupancy_type: "Mercantile",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-12-08",
      notice_of_fsi: "Comply-FSI",
      inspection_team: "FO2 Dizon / FO1 Ramos",
      fsic_number: "FSIC-25-0218",
      fsic_date_issued: "2025-12-12",
      expiration_date: null,
      notes: "Main hardware warehouse on Rizal Ave. Extinguishers verified.",
    },
    {
      record_number: "#042",
      id_number: "ID-2025-845",
      business_name: "Golden Bakehouse & Cafe",
      owner_name: "Maria Santos",
      mobile_number: "09175550142",
      address: "88 Mabini St., Commercial District",
      occupancy_type: "Mercantile",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-11-25",
      notice_of_fsi: "Passed",
      inspection_team: "SFO1 Bautista",
      fsic_number: "FSIC-25-0192",
      fsic_date_issued: "2025-11-30",
      expiration_date: null,
      notes: "2nd floor commercial kitchen. LPG shutoff valve checked.",
    },
    {
      record_number: "#043",
      id_number: "ID-2025-902",
      business_name: "St. Jude Community Pharmacy",
      owner_name: "Angela Cruz",
      mobile_number: "09985550110",
      address: "19 Bonifacio Blvd., Centro",
      occupancy_type: "Business",
      certificate_type: "FSIC_BUSINESS",
      io_date_issued: "2025-12-20",
      notice_of_fsi: "Passed",
      inspection_team: "FO3 Mendoza / FO1 Aquino",
      fsic_number: "FSIC-25-0244",
      fsic_date_issued: "2025-12-24",
      expiration_date: null,
      notes: "Entered 1-month renewal window.",
    },
    {
      record_number: "#044",
      id_number: "ID-2025-712",
      business_name: "Red Dragon Auto Supply",
      owner_name: "Carlos Tan",
      mobile_number: "09195550331",
      address: "305 National Highway, Zone 4",
      occupancy_type: "Storage",
      certificate_type: "FSIC_OCCUPANCY",
      io_date_issued: "2025-11-10",
      notice_of_fsi: "Notice to Comply",
      inspection_team: "FO2 Dizon",
      fsic_number: "FSIC-25-0155",
      fsic_date_issued: "2025-11-15",
      expiration_date: null,
      notes: "Overdue occupancy renewal inspection.",
    },
    {
      record_number: "#045",
      id_number: "ID-2026-104",
      business_name: "Sunrise Cold Storage Inc.",
      owner_name: "Elena Gomez",
      mobile_number: "09175550821",
      address: "Lot 14 Industrial Park Rd.",
      occupancy_type: "Storage",
      certificate_type: "FSEC",
      io_date_issued: "2026-04-11",
      notice_of_fsi: "Passed",
      inspection_team: "SFO1 Bautista",
      fsic_number: "FSEC-26-0089",
      fsic_date_issued: "2026-04-15",
      expiration_date: null,
      notes: "Building plan evaluation and FSEC clearance.",
    },
  ];

  const now = new Date().toISOString();
  return seeds.map((s, idx) => {
    const exp =
      s.expiration_date || computeExpirationDate(s.fsic_date_issued);
    const info = calculateCountdownBadge(exp, DEFAULT_TODAY);
    return {
      id: idx + 1,
      record_number: s.record_number,
      id_number: s.id_number,
      business_name: s.business_name,
      owner_name: s.owner_name,
      mobile_number: s.mobile_number,
      address: s.address || "",
      occupancy_type: s.occupancy_type || "Business",
      certificate_type: s.certificate_type || "FSIC_BUSINESS",
      io_date_issued: s.io_date_issued,
      notice_of_fsi: s.notice_of_fsi,
      inspection_team: s.inspection_team,
      fsic_number: s.fsic_number,
      fsic_date_issued: s.fsic_date_issued,
      expiration_date: exp,
      reminder_status: "PENDING",
      last_reminded_at: null,
      notes: s.notes,
      days_left: info.days_left,
      countdown_badge: info.badge_text,
      expiry_bucket: info.bucket,
      created_at: now,
      updated_at: now,
    };
  });
}

function createFreshStore(opts?: { unauthenticated?: boolean }): LocalStoreState {
  const unauth = opts?.unauthenticated ?? false;
  return {
    nextId: 6,
    clients: buildInitialClients(),
    history: [],
    smsLogs: [],
    auditLogs: [
      {
        id: 1,
        action_type: "SYSTEM_INIT",
        entity_type: "SYSTEM",
        entity_label: "FSAssist Local Database",
        details: "Initialized local station SQLite workspace with initial records.",
        created_at: new Date().toISOString(),
      },
    ],
    smsConfig: {
      mode: "Simulator",
      auto_send_enabled: false,
      template: DEFAULT_SMS_TEMPLATE,
      android_bridge_url: "http://192.168.1.50:8082/message",
      android_bridge_token: "",
      gsm_port: "/dev/ttyUSB0",
      gsm_baud: 115200,
      throttle_ms: 5000,
    },
    subscription: {
      tier: "FREE",
      is_pro_active: false,
      trial_used: false,
      station_name: "BFP Local Fire Station",
      install_id: "STN-8F3A-91C2",
      expires_at: null,
      days_remaining: null,
      status_state: "Free",
      message:
        "Free Base Tier — Activate a monthly Pro key to unlock Auto-Texting & Client Editing.",
    },
    stationLocation: (() => {
      try {
        return localStorage.getItem("fsa-station-location") || "Local Fire Station";
      } catch {
        return "Local Fire Station";
      }
    })(),
    stationProvince: (() => {
      try {
        return localStorage.getItem("fsa-station-province") || "";
      } catch {
        return "";
      }
    })(),
    stationMunicipality: (() => {
      try {
        return localStorage.getItem("fsa-station-municipality") || "";
      } catch {
        return "";
      }
    })(),
    admin: unauth
      ? null
      : {
          display_name: "SFO2 Station Admin",
          username: "admin",
          email: "admin@bfp.local",
          mobile_number: "09175550100",
          password: "StationAdmin#2026",
          recovery_key_normalized: "FSA-REC-DEMO-0000-0000",
        },
    isAuthenticated: !unauth,
    smtp: {
      host: "smtp.gmail.com",
      port: 587,
      username: "",
      app_password: "",
      from_name: "FSAssist Local Security",
    },
    challenges: [],
  };
}

// In a live browser tab (outside Vitest), start unauthenticated so first-run setup & login work identically to desktop
const isVitestEnv = import.meta.env.MODE === "test";
let mockStore: LocalStoreState = createFreshStore({
  unauthenticated: !isVitestEnv,
});
const listeners = new Set<() => void>();

type SaveDialogResolver = (
  defaultFileName: string,
  extension: string
) => Promise<string | null>;

let mockSaveDialogResolver: SaveDialogResolver | null = null;
let mockFilePickerResolver: (() => Promise<string | null>) | null = null;
let mockUpdateCheckResponse: UpdateCheckResult | null = null;

export function setMockSaveDialogResolver(
  resolver: SaveDialogResolver | null
): void {
  mockSaveDialogResolver = resolver;
}

export function setMockFilePickerResolver(
  resolver: (() => Promise<string | null>) | null
): void {
  mockFilePickerResolver = resolver;
}

export function setMockUpdateCheckResponse(
  response: UpdateCheckResult | null
): void {
  mockUpdateCheckResponse = response;
}

export function subscribeStateChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

function requireMockAuthenticated(): void {
  if (!mockStore.isAuthenticated || !mockStore.admin) {
    throw new Error(
      "Authentication required. Please sign in as Station Admin."
    );
  }
}

function appendAuditLog(
  action_type: string,
  entity_type: string,
  entity_label: string,
  details: string
) {
  mockStore.auditLogs.unshift({
    id: mockStore.auditLogs.length + 1,
    action_type,
    entity_type,
    entity_label,
    details,
    created_at: new Date().toISOString(),
  });
}

export function resetMockBackendState(opts?: { unauthenticated?: boolean }) {
  mockStore = createFreshStore(opts);
  mockSaveDialogResolver = null;
  mockFilePickerResolver = null;
  mockUpdateCheckResponse = null;
  notifyListeners();
}

function buildMockAuthStatus(): AuthStatus {
  const admin = mockStore.admin;
  const isAuth = Boolean(admin && mockStore.isAuthenticated);
  const profile: AdminProfile | null = admin
    ? {
        display_name: admin.display_name,
        username: admin.username,
        email: isAuth ? admin.email : "",
        mobile_number: isAuth ? admin.mobile_number : "",
        masked_email: maskEmail(admin.email),
        masked_mobile: maskMobile(admin.mobile_number),
      }
    : null;
  const smtpConfigured = Boolean(
    mockStore.smtp.host.trim() &&
      mockStore.smtp.username.trim() &&
      mockStore.smtp.app_password.trim()
  );
  const smsHardwareReady = Boolean(
    admin?.mobile_number.trim() && mockStore.smsConfig.mode !== "Simulator"
  );
  return {
    has_admin: Boolean(admin),
    is_authenticated: isAuth,
    admin: profile,
    smtp_configured: smtpConfigured,
    sms_hardware_ready: smsHardwareReady,
  };
}

// --- Station Admin Authentication & Password Recovery API ---

export async function getAuthStatus(): Promise<AuthStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<AuthStatus>("cmd_get_auth_status");
  }
  return buildMockAuthStatus();
}

export async function registerAdmin(
  input: RegisterAdminInput
): Promise<RegisterAdminResult> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<RegisterAdminResult>("cmd_register_admin", {
      input,
    });
    notifyListeners();
    return res;
  }
  if (mockStore.admin) {
    throw new Error(
      "A Station Admin account already exists on this workstation."
    );
  }
  const display_name = input.display_name.trim();
  if (!display_name) throw new Error("Admin Name / Rank is required.");
  const username = input.username.trim().toLowerCase();
  if (username.length < 3) {
    throw new Error("Username must be at least 3 characters.");
  }
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@")) {
    throw new Error("Please enter a valid admin email address.");
  }
  if (input.password.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  const recovery_key = generateMockRecoveryKey();
  mockStore.admin = {
    display_name,
    username,
    email,
    mobile_number: input.mobile_number.trim(),
    password: input.password,
    recovery_key_normalized: normalizeRecoveryKey(recovery_key),
  };
  if (input.smtp && (input.smtp.username.trim() || input.smtp.app_password.trim())) {
    mockStore.smtp = {
      host: input.smtp.host.trim() || "smtp.gmail.com",
      port: input.smtp.port || 587,
      username: input.smtp.username.trim(),
      app_password: input.smtp.app_password.trim(),
      from_name: input.smtp.from_name.trim() || "FSAssist Local Security",
    };
  }
  mockStore.isAuthenticated = true;
  appendAuditLog(
    "ADMIN_REGISTERED",
    "AUTH",
    display_name,
    `Created local Station Admin account (${username}).`
  );
  notifyListeners();
  return {
    status: buildMockAuthStatus(),
    recovery_key,
  };
}

export async function loginAdmin(
  identifier: string,
  password: string
): Promise<AuthStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<AuthStatus>("cmd_login_admin", {
      identifier,
      password,
    });
    notifyListeners();
    return res;
  }
  const admin = mockStore.admin;
  if (!admin) {
    throw new Error("No Station Admin account is set up yet.");
  }
  const ident = identifier.trim().toLowerCase();
  const matches =
    ident === admin.username.toLowerCase() ||
    ident === admin.email.toLowerCase();
  if (!matches || password !== admin.password) {
    appendAuditLog(
      "AUTH_LOGIN_FAILED",
      "AUTH",
      admin.username,
      "Failed Station Admin sign-in attempt."
    );
    throw new Error("Invalid username/email or password.");
  }
  mockStore.isAuthenticated = true;
  appendAuditLog(
    "AUTH_LOGIN_SUCCESS",
    "AUTH",
    admin.display_name,
    `Signed in as Station Admin (${admin.username}).`
  );
  notifyListeners();
  return buildMockAuthStatus();
}

export async function logoutAdmin(): Promise<AuthStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<AuthStatus>("cmd_logout_admin");
    notifyListeners();
    return res;
  }
  mockStore.isAuthenticated = false;
  appendAuditLog(
    "AUTH_LOGOUT",
    "AUTH",
    "Station Admin",
    "Locked and signed out of FSAssist session."
  );
  notifyListeners();
  return buildMockAuthStatus();
}

export async function changeAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>("cmd_change_admin_password", {
      currentPassword,
      newPassword,
    });
    notifyListeners();
    return;
  }
  requireMockAuthenticated();
  if (!mockStore.admin || mockStore.admin.password !== currentPassword) {
    throw new Error("Current password is incorrect.");
  }
  if (newPassword.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  mockStore.admin.password = newPassword;
  appendAuditLog(
    "ADMIN_PASSWORD_CHANGED",
    "AUTH",
    mockStore.admin.display_name,
    "Updated Station Admin password from Settings."
  );
  notifyListeners();
}

export async function updateAdminProfile(
  input: UpdateAdminProfileInput
): Promise<AuthStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<AuthStatus>("cmd_update_admin_profile", {
      input,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.admin) throw new Error("No Station Admin account found.");
  if (!input.display_name.trim()) {
    throw new Error("Admin Name / Rank is required.");
  }
  if (input.username.trim().length < 3) {
    throw new Error("Username must be at least 3 characters.");
  }
  if (!input.email.trim().includes("@")) {
    throw new Error("Please enter a valid admin email address.");
  }
  mockStore.admin = {
    ...mockStore.admin,
    display_name: input.display_name.trim(),
    username: input.username.trim().toLowerCase(),
    email: input.email.trim().toLowerCase(),
    mobile_number: input.mobile_number.trim(),
  };
  notifyListeners();
  return buildMockAuthStatus();
}

export async function regenerateRecoveryKey(
  currentPassword: string
): Promise<string> {
  if (isTauriRuntime()) {
    const key = await tauriInvoke<string>("cmd_regenerate_recovery_key", {
      currentPassword,
    });
    notifyListeners();
    return key;
  }
  requireMockAuthenticated();
  if (!mockStore.admin || mockStore.admin.password !== currentPassword) {
    throw new Error("Current password is incorrect.");
  }
  const newKey = generateMockRecoveryKey();
  mockStore.admin.recovery_key_normalized = normalizeRecoveryKey(newKey);
  notifyListeners();
  return newKey;
}

export async function getSmtpConfig(): Promise<SmtpConfig> {
  if (isTauriRuntime()) {
    return tauriInvoke<SmtpConfig>("cmd_get_smtp_config");
  }
  requireMockAuthenticated();
  return {
    host: mockStore.smtp.host,
    port: mockStore.smtp.port,
    username: mockStore.smtp.username,
    from_name: mockStore.smtp.from_name,
    has_password: Boolean(mockStore.smtp.app_password.trim()),
  };
}

export async function saveSmtpConfig(
  input: SmtpConfigInput
): Promise<SmtpConfig> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SmtpConfig>("cmd_save_smtp_config", {
      input,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  mockStore.smtp = {
    host: input.host.trim() || "smtp.gmail.com",
    port: input.port || 587,
    username: input.username.trim(),
    app_password: input.app_password.trim() || mockStore.smtp.app_password,
    from_name: input.from_name.trim() || "FSAssist Local Security",
  };
  notifyListeners();
  return getSmtpConfig();
}

export async function sendTestSmtpEmail(): Promise<string> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>("cmd_send_test_smtp_email");
  }
  requireMockAuthenticated();
  if (
    !mockStore.smtp.host.trim() ||
    !mockStore.smtp.username.trim() ||
    !mockStore.smtp.app_password.trim()
  ) {
    throw new Error(
      "Local SMTP is incomplete. Enter SMTP Host, Sender Email, and App Password first."
    );
  }
  return `Test email sent to ${mockStore.admin?.email || "admin"}.`;
}

export function createMockResetCodeForTesting(
  channel: "EMAIL" | "SMS"
): string {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  for (const c of mockStore.challenges) {
    if (c.channel === channel) c.used = true;
  }
  mockStore.challenges.push({
    channel,
    code,
    expires_at_ms: Date.now() + 10 * 60 * 1000,
    attempts: 0,
    used: false,
  });
  return code;
}

export async function requestPasswordResetCode(
  channel: "EMAIL" | "SMS"
): Promise<string> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>("cmd_request_password_reset_code", { channel });
  }
  const admin = mockStore.admin;
  if (!admin) throw new Error("No Station Admin account found.");
  if (channel === "EMAIL") {
    if (
      !mockStore.smtp.host.trim() ||
      !mockStore.smtp.username.trim() ||
      !mockStore.smtp.app_password.trim()
    ) {
      throw new Error(
        "Local SMTP email is not configured on this station PC. Please use Station SMS Code or your Emergency Recovery Key."
      );
    }
    createMockResetCodeForTesting("EMAIL");
    return `Sent 6-digit verification code to ${maskEmail(admin.email)}.`;
  }
  if (!admin.mobile_number.trim()) {
    throw new Error(
      "No Admin mobile number is saved on this account. Please use Email Code or your Emergency Recovery Key."
    );
  }
  if (mockStore.smsConfig.mode === "Simulator") {
    throw new Error(
      "No real SMS hardware connected (SMS mode is currently set to Simulator). Connect your station Android phone or USB GSM modem, or reset using Email Code or your Emergency Recovery Key."
    );
  }
  createMockResetCodeForTesting("SMS");
  return `Sent 6-digit SMS code to ${maskMobile(admin.mobile_number)}.`;
}

export async function resetPasswordWithCode(
  channel: "EMAIL" | "SMS",
  code: string,
  newPassword: string
): Promise<AuthStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<AuthStatus>("cmd_reset_password_with_code", {
      channel,
      code,
      newPassword,
    });
    notifyListeners();
    return res;
  }
  if (!mockStore.admin) throw new Error("No Station Admin account found.");
  if (newPassword.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  const active = [...mockStore.challenges]
    .reverse()
    .find((c) => c.channel === channel && !c.used);
  if (!active) {
    throw new Error(
      "No active verification code found. Please request a new code."
    );
  }
  if (Date.now() > active.expires_at_ms || active.attempts >= 5) {
    active.used = true;
    throw new Error(
      "This verification code has expired or exceeded the maximum attempts. Please request a new code."
    );
  }
  if (code.trim() !== active.code) {
    active.attempts += 1;
    if (active.attempts >= 5) {
      throw new Error(
        "Too many incorrect attempts. This verification code has been invalidated."
      );
    }
    throw new Error("Invalid 6-digit verification code.");
  }
  active.used = true;
  mockStore.admin.password = newPassword;
  mockStore.isAuthenticated = true;
  notifyListeners();
  return buildMockAuthStatus();
}

export async function resetPasswordWithRecoveryKey(
  recoveryKey: string,
  newPassword: string
): Promise<RegisterAdminResult> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<RegisterAdminResult>(
      "cmd_reset_password_with_recovery_key",
      { recoveryKey, newPassword }
    );
    notifyListeners();
    return res;
  }
  if (!mockStore.admin) throw new Error("No Station Admin account found.");
  if (newPassword.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }
  if (
    normalizeRecoveryKey(recoveryKey) !==
    mockStore.admin.recovery_key_normalized
  ) {
    throw new Error("Invalid Emergency Recovery Key.");
  }
  const rotatedKey = generateMockRecoveryKey();
  mockStore.admin.password = newPassword;
  mockStore.admin.recovery_key_normalized = normalizeRecoveryKey(rotatedKey);
  mockStore.isAuthenticated = true;
  notifyListeners();
  return {
    status: buildMockAuthStatus(),
    recovery_key: rotatedKey,
  };
}

// --- Protected Station Registry, SMS, Subscription & Audit API ---

export async function listAuditLogs(): Promise<AuditLogEntry[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<AuditLogEntry[]>("cmd_list_audit_logs");
  }
  requireMockAuthenticated();
  return [...mockStore.auditLogs];
}

export async function listClients(
  filter: ClientFilter = {}
): Promise<ClientRecord[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<ClientRecord[]>("cmd_list_clients", { filter });
  }
  requireMockAuthenticated();
  const needle = (filter.search || "").trim().toLowerCase();
  const bucket = (filter.bucket || "").trim().toUpperCase();
  const certType = (filter.certificate_type || "").trim().toUpperCase();

  return [...mockStore.clients]
    .sort((a, b) => {
      if (!a.expiration_date && !b.expiration_date) return b.id - a.id;
      if (!a.expiration_date) return 1;
      if (!b.expiration_date) return -1;
      return a.expiration_date.localeCompare(b.expiration_date);
    })
    .filter((rec) => {
      if (certType && certType !== "ALL") {
        if (
          (rec.certificate_type || "FSIC_BUSINESS").toUpperCase() !== certType
        ) {
          return false;
        }
      }
      if (needle) {
        const hit =
          rec.record_number.toLowerCase().includes(needle) ||
          rec.id_number.toLowerCase().includes(needle) ||
          rec.business_name.toLowerCase().includes(needle) ||
          rec.owner_name.toLowerCase().includes(needle) ||
          rec.fsic_number.toLowerCase().includes(needle) ||
          rec.inspection_team.toLowerCase().includes(needle) ||
          rec.notice_of_fsi.toLowerCase().includes(needle) ||
          rec.mobile_number.toLowerCase().includes(needle) ||
          (rec.address || "").toLowerCase().includes(needle) ||
          (rec.occupancy_type || "").toLowerCase().includes(needle);
        if (!hit) return false;
      }
      if (bucket && bucket !== "ALL") {
        if (
          (bucket === "EXPIRING_30D" || bucket === "EXPIRINGSOON30D") &&
          rec.expiry_bucket !== "ExpiringSoon30d"
        )
          return false;
        if (bucket === "OVERDUE" && rec.expiry_bucket !== "Overdue")
          return false;
        if (bucket === "VALID" && rec.expiry_bucket !== "Valid") return false;
        if (
          (bucket === "PENDING_FSIC" || bucket === "PENDINGFSIC") &&
          rec.expiry_bucket !== "PendingFsic"
        )
          return false;
      }
      return true;
    });
}

export async function createClient(input: ClientInput): Promise<ClientRecord> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<ClientRecord>("cmd_create_client", { input });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to add new clients.");
  }
  const now = new Date().toISOString();
  const exp =
    input.expiration_date?.trim() ||
    computeExpirationDate(input.fsic_date_issued);
  const info = calculateCountdownBadge(exp, DEFAULT_TODAY);
  const created: ClientRecord = {
    id: mockStore.nextId++,
    record_number: input.record_number.trim(),
    id_number: input.id_number.trim(),
    business_name: input.business_name.trim(),
    owner_name: input.owner_name.trim(),
    mobile_number: input.mobile_number.trim(),
    address: (input.address || "").trim(),
    occupancy_type: (input.occupancy_type || "Business").trim() || "Business",
    certificate_type:
      (input.certificate_type || "FSIC_BUSINESS").trim() || "FSIC_BUSINESS",
    io_date_issued: input.io_date_issued?.trim() || null,
    notice_of_fsi: input.notice_of_fsi.trim(),
    inspection_team: input.inspection_team.trim(),
    fsic_number: input.fsic_number.trim(),
    fsic_date_issued: input.fsic_date_issued?.trim() || null,
    expiration_date: exp,
    reminder_status: "PENDING",
    last_reminded_at: null,
    notes: (input.notes || "").trim(),
    days_left: info.days_left,
    countdown_badge: info.badge_text,
    expiry_bucket: info.bucket,
    created_at: now,
    updated_at: now,
  };
  mockStore.clients.push(created);
  appendAuditLog(
    "CREATE_CLIENT",
    "CLIENT",
    created.business_name,
    `Created ${created.certificate_type} record ${created.record_number} (ID: ${created.id_number}, Occupancy: ${created.occupancy_type}).`
  );
  notifyListeners();
  return created;
}

export async function updateClient(
  id: number,
  input: ClientInput
): Promise<ClientRecord> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<ClientRecord>("cmd_update_client", {
      id,
      input,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to edit client records.");
  }
  const idx = mockStore.clients.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error(`Client not found: ${id}`);
  const exp =
    input.expiration_date?.trim() ||
    computeExpirationDate(input.fsic_date_issued);
  const info = calculateCountdownBadge(exp, DEFAULT_TODAY);
  const updated: ClientRecord = {
    ...mockStore.clients[idx],
    record_number: input.record_number.trim(),
    id_number: input.id_number.trim(),
    business_name: input.business_name.trim(),
    owner_name: input.owner_name.trim(),
    mobile_number: input.mobile_number.trim(),
    address:
      input.address !== undefined
        ? input.address.trim()
        : mockStore.clients[idx].address || "",
    occupancy_type:
      input.occupancy_type?.trim() ||
      mockStore.clients[idx].occupancy_type ||
      "Business",
    certificate_type:
      input.certificate_type?.trim() ||
      mockStore.clients[idx].certificate_type ||
      "FSIC_BUSINESS",
    io_date_issued: input.io_date_issued?.trim() || null,
    notice_of_fsi: input.notice_of_fsi.trim(),
    inspection_team: input.inspection_team.trim(),
    fsic_number: input.fsic_number.trim(),
    fsic_date_issued: input.fsic_date_issued?.trim() || null,
    expiration_date: exp,
    notes: (input.notes || "").trim(),
    days_left: info.days_left,
    countdown_badge: info.badge_text,
    expiry_bucket: info.bucket,
    updated_at: new Date().toISOString(),
  };
  mockStore.clients[idx] = updated;
  appendAuditLog(
    "UPDATE_CLIENT",
    "CLIENT",
    updated.business_name,
    `Updated client details / remarks for ${updated.record_number} (FSIC: ${updated.fsic_number || "N/A"}).`
  );
  notifyListeners();
  return updated;
}

export async function deleteClient(id: number): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>("cmd_delete_client", { id });
    notifyListeners();
    return;
  }
  requireMockAuthenticated();
  const target = mockStore.clients.find((c) => c.id === id);
  mockStore.clients = mockStore.clients.filter((c) => c.id !== id);
  if (target) {
    appendAuditLog(
      "DELETE_CLIENT",
      "CLIENT",
      target.business_name,
      `Deleted client record ${target.record_number} (ID: ${target.id_number}).`
    );
  }
  notifyListeners();
}

export async function renewClient(
  id: number,
  input: RenewClientInput
): Promise<ClientRecord> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<ClientRecord>("cmd_renew_client", {
      id,
      input,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error(
      "PRO subscription required to edit or renew client records."
    );
  }
  const idx = mockStore.clients.findIndex((c) => c.id === id);
  if (idx === -1) throw new Error(`Client not found: ${id}`);
  const current = mockStore.clients[idx];
  const now = new Date().toISOString();

  mockStore.history.unshift({
    id: mockStore.history.length + 1,
    client_id: current.id,
    io_date_issued: current.io_date_issued,
    notice_of_fsi: current.notice_of_fsi,
    inspection_team: current.inspection_team,
    fsic_number: current.fsic_number,
    fsic_date_issued: current.fsic_date_issued,
    expiration_date: current.expiration_date,
    archived_at: now,
  });

  const exp =
    input.expiration_date?.trim() ||
    computeExpirationDate(input.fsic_date_issued);
  const info = calculateCountdownBadge(exp, DEFAULT_TODAY);

  const renewed: ClientRecord = {
    ...current,
    io_date_issued: input.io_date_issued.trim(),
    notice_of_fsi: input.notice_of_fsi.trim(),
    inspection_team: input.inspection_team.trim(),
    fsic_number: input.fsic_number.trim(),
    fsic_date_issued: input.fsic_date_issued.trim(),
    expiration_date: exp,
    reminder_status: "PENDING",
    days_left: info.days_left,
    countdown_badge: info.badge_text,
    expiry_bucket: info.bucket,
    updated_at: now,
  };
  mockStore.clients[idx] = renewed;
  appendAuditLog(
    "RENEW_CLIENT",
    "CLIENT",
    renewed.business_name,
    `Renewed certificate to ${renewed.fsic_number} (Expires: ${renewed.expiration_date}); previous cycle archived.`
  );
  notifyListeners();
  return renewed;
}

export async function getRenewalHistory(
  clientId: number
): Promise<RenewalHistoryEntry[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<RenewalHistoryEntry[]>("cmd_get_renewal_history", {
      clientId,
    });
  }
  requireMockAuthenticated();
  return mockStore.history.filter((h) => h.client_id === clientId);
}

export async function seedDemoClients(): Promise<number> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<number>("cmd_seed_demo_clients");
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  mockStore.clients = buildInitialClients();
  notifyListeners();
  return mockStore.clients.length;
}

export async function getSubscriptionStatus(): Promise<SubscriptionStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SubscriptionStatus>("cmd_get_subscription_status");
  }
  requireMockAuthenticated();
  return { ...mockStore.subscription };
}

export async function activateLicenseKey(
  licenseKey: string
): Promise<SubscriptionStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SubscriptionStatus>(
      "cmd_activate_license_key",
      { licenseKey }
    );
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  const trimmed = licenseKey.trim();
  if (!trimmed.startsWith("FSA-PRO-") || !trimmed.includes(".")) {
    throw new Error("Invalid license key format. Must start with FSA-PRO-");
  }
  mockStore.subscription = {
    tier: "PRO",
    is_pro_active: true,
    trial_used: mockStore.subscription.trial_used,
    station_name: "BFP Central Fire Station",
    install_id: mockStore.subscription.install_id,
    expires_at: "2026-12-25",
    days_remaining: 30,
    status_state: "ProActive",
    message: "Pro Monthly Active (30 days remaining)",
  };
  notifyListeners();
  return { ...mockStore.subscription };
}

export async function activateDemoProLicense(
  stationName?: string
): Promise<SubscriptionStatus> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SubscriptionStatus>(
      "cmd_activate_demo_pro_license",
      { stationName }
    );
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (mockStore.subscription.trial_used) {
    throw new Error(
      "The 30-day free trial has already been used on this station and cannot be activated again."
    );
  }
  mockStore.subscription = {
    tier: "PRO",
    is_pro_active: true,
    trial_used: true,
    station_name: stationName || "BFP Central Fire Station",
    install_id: mockStore.subscription.install_id,
    expires_at: "2026-12-25",
    days_remaining: 30,
    status_state: "ProActive",
    message: "30-Day Free Trial Active (30 days remaining)",
  };
  appendAuditLog(
    "ACTIVATE_TRIAL",
    "SUBSCRIPTION",
    mockStore.subscription.station_name,
    `Activated one-time 30-day free trial (Expires: ${mockStore.subscription.expires_at}).`
  );
  notifyListeners();
  return { ...mockStore.subscription };
}

export async function getSmsConfig(): Promise<SmsConfig> {
  if (isTauriRuntime()) {
    return tauriInvoke<SmsConfig>("cmd_get_sms_config");
  }
  requireMockAuthenticated();
  return { ...mockStore.smsConfig };
}

export async function saveSmsConfig(config: SmsConfig): Promise<SmsConfig> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SmsConfig>("cmd_save_sms_config", { config });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  mockStore.smsConfig = { ...config };
  notifyListeners();
  return { ...mockStore.smsConfig };
}

export function countAttentionByCategory(
  clients: ClientRecord[]
): Record<string, number> {
  const counts: Record<string, number> = {
    FSIC_BUSINESS: 0,
    FSIC_OCCUPANCY: 0,
    FSEC: 0,
  };
  for (const c of clients) {
    if (
      c.expiry_bucket === "ExpiringSoon30d" ||
      c.expiry_bucket === "Overdue"
    ) {
      const key = (c.certificate_type || "FSIC_BUSINESS").toUpperCase();
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return counts;
}

export function renderSmsTemplate(
  template: string,
  client: ClientRecord
): string {
  return template
    .replaceAll("{owner_name}", client.owner_name)
    .replaceAll("{business_name}", client.business_name)
    .replaceAll("{fsic_number}", client.fsic_number || "N/A")
    .replaceAll("{expiration_date}", client.expiration_date || "N/A")
    .replaceAll("{countdown}", client.countdown_badge)
    .replaceAll("{id_number}", client.id_number);
}

export async function getDue30dClients(): Promise<ClientRecord[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<ClientRecord[]>("cmd_get_due_30d_clients");
  }
  requireMockAuthenticated();
  return mockStore.clients.filter(
    (c) =>
      c.expiry_bucket === "ExpiringSoon30d" && c.reminder_status !== "SENT_30D"
  );
}

export async function sendSingleSms(
  clientId: number,
  customMessage?: string
): Promise<SmsLogEntry> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SmsLogEntry>("cmd_send_single_sms", {
      clientId,
      customMessage,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to send SMS reminders.");
  }
  const client = mockStore.clients.find((c) => c.id === clientId);
  if (!client) throw new Error("Client not found");
  const msg =
    customMessage || renderSmsTemplate(mockStore.smsConfig.template, client);
  const now = new Date().toISOString();
  const validPhone = /^(09\d{9}|\+?639\d{9})$/.test(
    client.mobile_number.replace(/[^0-9+]/g, "")
  );

  const entry: SmsLogEntry = {
    id: mockStore.smsLogs.length + 1,
    client_id: client.id,
    recipient_number: client.mobile_number,
    message_body: msg,
    trigger_type: "MANUAL",
    transport_used: mockStore.smsConfig.mode.toUpperCase(),
    status: validPhone ? "SENT" : "FAILED",
    error_message: validPhone ? "" : "Invalid or empty mobile number",
    sent_at: now,
    cycle_expiration_date: client.expiration_date || "",
  };
  mockStore.smsLogs.unshift(entry);
  if (validPhone) {
    client.reminder_status =
      client.expiry_bucket === "ExpiringSoon30d" ? "SENT_30D" : "MANUAL_SENT";
    client.last_reminded_at = now;
  }
  appendAuditLog(
    "SEND_SMS",
    "SMS",
    client.business_name,
    `Dispatched SMS to ${client.mobile_number || "N/A"} (${entry.status}).`
  );
  notifyListeners();
  return entry;
}

export async function sendBatchSms(
  clientIds?: number[]
): Promise<BatchSmsResult> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<BatchSmsResult>("cmd_send_batch_sms", {
      clientIds,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to run batch Auto-Texting.");
  }
  const due = await getDue30dClients();
  const targets = clientIds
    ? due.filter((c) => clientIds.includes(c.id))
    : due;

  const logs: SmsLogEntry[] = [];
  let sent_count = 0;
  let failed_count = 0;

  for (const client of targets) {
    const entry = await sendSingleSms(client.id);
    entry.trigger_type = "AUTO_30D";
    if (entry.status === "SENT") sent_count++;
    else failed_count++;
    logs.push(entry);
  }

  notifyListeners();
  return {
    total_queued: targets.length,
    sent_count,
    skipped_already_sent: 0,
    failed_count,
    logs,
  };
}

export async function listSmsLogs(): Promise<SmsLogEntry[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<SmsLogEntry[]>("cmd_list_sms_logs");
  }
  requireMockAuthenticated();
  return [...mockStore.smsLogs];
}

// --- Excel / CSV Import & Save-As Dialog Export API ---

export async function pickSpreadsheetFile(): Promise<string | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({
      title: "Select Station Spreadsheet (.xlsx or .csv)",
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Excel & CSV Spreadsheets",
          extensions: ["xlsx", "xls", "csv"],
        },
      ],
    });
    if (!picked) return null;
    return Array.isArray(picked) ? picked[0] || null : picked;
  }
  if (mockFilePickerResolver) {
    return mockFilePickerResolver();
  }
  return null;
}

export async function previewSpreadsheet(
  pathOrContent: string
): Promise<ImportPreview> {
  if (isTauriRuntime()) {
    return tauriInvoke<ImportPreview>("cmd_preview_spreadsheet", {
      path: pathOrContent,
    });
  }
  requireMockAuthenticated();
  const lines = pathOrContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const headers = lines[0]
    ? lines[0].split(",").map((s) => s.trim())
    : [
        "Number",
        "ID Number",
        "IO Date Issued",
        "Notice of FSI",
        "Inspection Team",
        "FSIC Number",
        "FSIC Date Issued",
        "Name of Owner/Representative",
        "Business Name",
        "Mobile Number",
      ];
  const sample_rows = lines
    .slice(1, 6)
    .map((l) => l.split(",").map((s) => s.trim()));

  return {
    headers,
    suggested_mapping: {
      record_number: 0,
      id_number: 1,
      io_date_issued: 2,
      notice_of_fsi: 3,
      inspection_team: 4,
      fsic_number: 5,
      fsic_date_issued: 6,
      owner_name: 7,
      business_name: 8,
      mobile_number: 9,
      expiration_date: null,
    },
    sample_rows,
    total_rows: Math.max(0, lines.length - 1),
  };
}

export async function importSpreadsheet(
  pathOrContent: string,
  mapping: ColumnMapping,
  strategy: DuplicateStrategy
): Promise<ImportSummary> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<ImportSummary>("cmd_import_spreadsheet", {
      path: pathOrContent,
      mapping,
      strategy,
    });
    notifyListeners();
    return res;
  }
  requireMockAuthenticated();
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to import spreadsheets.");
  }
  const lines = pathOrContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = lines.slice(1).map((l) => l.split(",").map((s) => s.trim()));
  let imported_new = 0;
  let updated_existing = 0;
  let skipped_duplicates = 0;

  const getCol = (r: string[], idx: number | null) =>
    idx !== null && r[idx] !== undefined ? r[idx] : "";

  for (const r of rows) {
    const id_number = getCol(r, mapping.id_number);
    const business_name = getCol(r, mapping.business_name);
    if (!id_number && !business_name) continue;
    const existing = mockStore.clients.find(
      (c) => c.id_number.toLowerCase() === id_number.toLowerCase()
    );
    const input: ClientInput = {
      record_number:
        getCol(r, mapping.record_number) || `#0${mockStore.nextId}`,
      id_number,
      business_name,
      owner_name: getCol(r, mapping.owner_name),
      mobile_number: getCol(r, mapping.mobile_number),
      io_date_issued: getCol(r, mapping.io_date_issued) || null,
      notice_of_fsi: getCol(r, mapping.notice_of_fsi),
      inspection_team: getCol(r, mapping.inspection_team),
      fsic_number: getCol(r, mapping.fsic_number),
      fsic_date_issued: getCol(r, mapping.fsic_date_issued) || null,
      expiration_date: getCol(r, mapping.expiration_date) || null,
      notes: "",
    };

    if (existing && strategy === "SkipDuplicates") {
      skipped_duplicates++;
    } else if (existing && strategy === "UpdateExisting") {
      await updateClient(existing.id, input);
      updated_existing++;
    } else {
      await createClient(input);
      imported_new++;
    }
  }
  notifyListeners();
  return { imported_new, updated_existing, skipped_duplicates, errors: [] };
}

function formatMdyDate(iso: string | null | undefined): string {
  if (!iso || !iso.trim()) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso.trim();
  return `${Number(m[2])}/${Number(m[3])}/${Number(m[1])}`;
}

function buildCsvString(
  records: ClientRecord[],
  meta: StationExportMeta
): string {
  const headers = [
    "NO.",
    "PROVINCE",
    "CITY/MUNICIPALITY",
    "NAME OF ESTABLISHMENT (REFLECTED ON THE CERTIFICATE)",
    "ADDRESS",
    "CONTACT PERSON (CLIENT NAME)",
    "CONTACT NUMBER",
    "NATURE/TYPE OF BUSINESS",
    "LATEST FSIC NUMBER",
    "DATE OF FSIC ISSUED",
    "LATEST DATE OF INSPECTION",
    "REMARKS",
  ];
  const esc = (v: string) => {
    if (/[",\n\r]/.test(v)) {
      return `"${v.replace(/"/g, '""')}"`;
    }
    return v;
  };
  const rows = records.map((r, idx) =>
    [
      String(idx + 1),
      meta.province,
      meta.municipality,
      r.business_name,
      r.address || "",
      r.owner_name,
      r.mobile_number,
      r.occupancy_type || "Business",
      r.fsic_number,
      formatMdyDate(r.fsic_date_issued),
      formatMdyDate(r.io_date_issued),
      r.notes || "",
    ]
      .map((cell) => esc(String(cell)))
      .join(",")
  );
  return [headers.join(","), ...rows].join("\r\n");
}

function triggerBrowserBlobDownload(
  content: string,
  fileName: string,
  mimeType: string
): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  if (typeof URL.createObjectURL !== "function") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function exportClientsCsv(
  path: string = "FSAssist_Records.csv",
  filter?: ClientFilter
): Promise<number> {
  if (isTauriRuntime()) {
    return tauriInvoke<number>("cmd_export_csv", { path, filter });
  }
  requireMockAuthenticated();
  const records = await listClients(filter || {});
  return records.length;
}

export async function exportClientsXlsx(
  path: string = "FSAssist_Report.xlsx",
  filter?: ClientFilter
): Promise<number> {
  if (isTauriRuntime()) {
    return tauriInvoke<number>("cmd_export_xlsx", { path, filter });
  }
  requireMockAuthenticated();
  const records = await listClients(filter || {});
  return records.length;
}

export async function promptAndExportCsv(
  filter?: ClientFilter
): Promise<ExportSaveResult> {
  const dateTag = new Date().toISOString().slice(0, 10);
  const defaultName = `FSAssist_Records_${dateTag}.csv`;

  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const selectedPath = await save({
      title: "Save FSAssist CSV Export",
      defaultPath: defaultName,
      filters: [{ name: "CSV Spreadsheet (.csv)", extensions: ["csv"] }],
    });
    if (!selectedPath) {
      return { cancelled: true, count: 0, path: null };
    }
    const finalPath = selectedPath.toLowerCase().endsWith(".csv")
      ? selectedPath
      : `${selectedPath}.csv`;
    const count = await tauriInvoke<number>("cmd_export_csv", {
      path: finalPath,
      filter,
    });
    notifyListeners();
    return { cancelled: false, count, path: finalPath };
  }

  requireMockAuthenticated();
  const records = await listClients(filter || {});

  if (mockSaveDialogResolver) {
    const target = await mockSaveDialogResolver(defaultName, "csv");
    if (!target) return { cancelled: true, count: 0, path: null };
    appendAuditLog(
      "EXPORT_CSV",
      "EXPORT",
      "CSV Export",
      `Exported ${records.length} record(s) to ${target}.`
    );
    notifyListeners();
    return { cancelled: false, count: records.length, path: target };
  }

  const win = typeof window !== "undefined" ? (window as unknown as Record<string, unknown>) : {};
  if (typeof win.showSaveFilePicker === "function") {
    try {
      const handle = await (
        win.showSaveFilePicker as (opts: unknown) => Promise<{
          name: string;
          createWritable: () => Promise<{
            write: (data: string) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>
      )({
        suggestedName: defaultName,
        types: [
          {
            description: "CSV Spreadsheet",
            accept: { "text/csv": [".csv"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      const meta = await getStationExportMeta();
      await writable.write(buildCsvString(records, meta));
      await writable.close();
      return { cancelled: false, count: records.length, path: handle.name };
    } catch {
      return { cancelled: true, count: 0, path: null };
    }
  }

  const meta = await getStationExportMeta();
  triggerBrowserBlobDownload(
    buildCsvString(records, meta),
    defaultName,
    "text/csv;charset=utf-8;"
  );
  return { cancelled: false, count: records.length, path: defaultName };
}

export async function promptAndExportXlsx(
  filter?: ClientFilter
): Promise<ExportSaveResult> {
  const dateTag = new Date().toISOString().slice(0, 10);
  const defaultName = `FSAssist_Report_${dateTag}.xlsx`;

  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const selectedPath = await save({
      title: "Save FSAssist Excel (.xlsx) Report",
      defaultPath: defaultName,
      filters: [{ name: "Excel Workbook (.xlsx)", extensions: ["xlsx"] }],
    });
    if (!selectedPath) {
      return { cancelled: true, count: 0, path: null };
    }
    const finalPath = selectedPath.toLowerCase().endsWith(".xlsx")
      ? selectedPath
      : `${selectedPath}.xlsx`;
    const count = await tauriInvoke<number>("cmd_export_xlsx", {
      path: finalPath,
      filter,
    });
    notifyListeners();
    return { cancelled: false, count, path: finalPath };
  }

  requireMockAuthenticated();
  const records = await listClients(filter || {});

  if (mockSaveDialogResolver) {
    const target = await mockSaveDialogResolver(defaultName, "xlsx");
    if (!target) return { cancelled: true, count: 0, path: null };
    appendAuditLog(
      "EXPORT_XLSX",
      "EXPORT",
      "Excel (.xlsx) Export",
      `Exported ${records.length} record(s) to ${target}.`
    );
    notifyListeners();
    return { cancelled: false, count: records.length, path: target };
  }

  const meta = await getStationExportMeta();
  triggerBrowserBlobDownload(
    buildCsvString(records, meta),
    defaultName,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  return { cancelled: false, count: records.length, path: defaultName };
}

export async function saveRecoveryKeyFile(
  recoveryKey: string
): Promise<string | null> {
  const defaultName = "FSAssist_Emergency_Recovery_Key.txt";
  const content = [
    "FSAssist Station Admin — Emergency Recovery Key",
    "===============================================",
    "",
    `Recovery Key: ${recoveryKey}`,
    "",
    "Keep this file in a safe place (e.g., a station flash drive or printed folder).",
    "You can use this key on the FSAssist Sign-In screen under Forgot Password -> Recovery Key.",
    "Copyright (c) 2026 Absos. All rights reserved.",
    "",
  ].join("\r\n");

  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const selectedPath = await save({
      title: "Save Emergency Recovery Key",
      defaultPath: defaultName,
      filters: [{ name: "Text File (.txt)", extensions: ["txt"] }],
    });
    if (!selectedPath) return null;
    await tauriInvoke<void>("cmd_save_text_file", {
      path: selectedPath,
      content,
    });
    return selectedPath;
  }

  if (mockSaveDialogResolver) {
    return mockSaveDialogResolver(defaultName, "txt");
  }

  triggerBrowserBlobDownload(content, defaultName, "text/plain;charset=utf-8;");
  return defaultName;
}

// --- Station Settings & GitHub Auto-Updater API ---

export async function getStationLocation(): Promise<string> {
  if (isTauriRuntime()) {
    return tauriInvoke<string>("cmd_get_station_location");
  }
  return mockStore.stationLocation;
}

export async function saveStationLocation(location: string): Promise<string> {
  if (isTauriRuntime()) {
    const saved = await tauriInvoke<string>("cmd_save_station_location", {
      location,
    });
    notifyListeners();
    return saved;
  }
  requireMockAuthenticated();
  const cleaned = location.trim() || "Local Fire Station";
  mockStore.stationLocation = cleaned;
  try {
    localStorage.setItem("fsa-station-location", cleaned);
  } catch {
    // ignore
  }
  appendAuditLog(
    "UPDATE_STATION_LOCATION",
    "SETTINGS",
    cleaned,
    `Updated station header location to "FSAssist - ${cleaned}".`
  );
  notifyListeners();
  return cleaned;
}

export async function getStationExportMeta(): Promise<StationExportMeta> {
  if (isTauriRuntime()) {
    return tauriInvoke<StationExportMeta>("cmd_get_station_export_meta");
  }
  return {
    province: mockStore.stationProvince,
    municipality: mockStore.stationMunicipality || mockStore.stationLocation,
  };
}

export async function saveStationExportMeta(
  meta: StationExportMeta
): Promise<StationExportMeta> {
  if (isTauriRuntime()) {
    const saved = await tauriInvoke<StationExportMeta>(
      "cmd_save_station_export_meta",
      { meta }
    );
    notifyListeners();
    return saved;
  }
  requireMockAuthenticated();
  mockStore.stationProvince = meta.province.trim();
  mockStore.stationMunicipality = meta.municipality.trim();
  try {
    localStorage.setItem("fsa-station-province", mockStore.stationProvince);
    localStorage.setItem(
      "fsa-station-municipality",
      mockStore.stationMunicipality
    );
  } catch {
    // ignore
  }
  notifyListeners();
  return getStationExportMeta();
}

export async function checkGithubUpdate(): Promise<UpdateCheckResult> {
  if (isTauriRuntime()) {
    return tauriInvoke<UpdateCheckResult>("cmd_check_github_update");
  }
  if (mockUpdateCheckResponse) {
    return { ...mockUpdateCheckResponse };
  }
  if (typeof fetch === "function" && !isVitestEnv) {
    try {
      const resp = await fetch(
        "https://api.github.com/repos/Kashkinnn/FSAssist/releases/latest",
        { headers: { Accept: "application/vnd.github+json" } }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          tag_name?: string;
          name?: string;
          body?: string;
          published_at?: string;
          html_url?: string;
          assets?: Array<{
            name: string;
            browser_download_url: string;
            size: number;
          }>;
        };
        const latest = (data.tag_name || APP_VERSION).replace(/^[vV]/, "");
        const parse = (v: string) =>
          v
            .split("-")[0]
            .split(".")
            .map((n) => Number(n) || 0);
        const [cMaj, cMin, cPat] = parse(APP_VERSION);
        const [lMaj, lMin, lPat] = parse(latest);
        const isNewer =
          lMaj > cMaj ||
          (lMaj === cMaj && lMin > cMin) ||
          (lMaj === cMaj && lMin === cMin && lPat > cPat);
        const exeAsset =
          data.assets?.find((a) => a.name.toLowerCase().endsWith("-setup.exe")) ||
          data.assets?.[0] ||
          null;
        return {
          current_version: APP_VERSION,
          latest_version: latest,
          update_available: isNewer,
          release_title: data.name || `FSAssist v${latest}`,
          release_notes: data.body || "",
          published_at: data.published_at || "",
          asset_name: exeAsset?.name || null,
          asset_url: exeAsset?.browser_download_url || null,
          asset_size: exeAsset?.size || null,
          checksum_url: null,
          html_url:
            data.html_url ||
            "https://github.com/Kashkinnn/FSAssist/releases",
        };
      }
    } catch {
      // fall through to offline/up-to-date default
    }
  }
  return {
    current_version: APP_VERSION,
    latest_version: APP_VERSION,
    update_available: false,
    release_title: `FSAssist v${APP_VERSION}`,
    release_notes: "You are running the latest version of FSAssist.",
    published_at: "",
    asset_name: null,
    asset_url: null,
    asset_size: null,
    checksum_url: null,
    html_url: "https://github.com/Kashkinnn/FSAssist/releases",
  };
}

export async function downloadAndInstallUpdate(
  info: UpdateCheckResult
): Promise<string> {
  if (!info.asset_url || !info.asset_name) {
    throw new Error(
      "No compatible installer asset is attached to this GitHub Release."
    );
  }
  if (isTauriRuntime()) {
    return tauriInvoke<string>("cmd_download_and_install_update", {
      assetUrl: info.asset_url,
      assetName: info.asset_name,
      checksumUrl: info.checksum_url,
    });
  }
  if (typeof window !== "undefined") {
    window.open(info.asset_url, "_blank", "noopener,noreferrer");
  }
  return info.asset_name;
}
