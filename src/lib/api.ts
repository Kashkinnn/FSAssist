import {
  AuditLogEntry,
  BatchSmsResult,
  ClientFilter,
  ClientInput,
  ClientRecord,
  ColumnMapping,
  DuplicateStrategy,
  ExpiryBucket,
  ImportPreview,
  ImportSummary,
  RenewClientInput,
  RenewalHistoryEntry,
  SmsConfig,
  SmsLogEntry,
  SubscriptionStatus,
} from "../types";

const DEFAULT_TODAY = "2026-11-25";

const DEFAULT_SMS_TEMPLATE =
  "BFP REMINDER: Good day {owner_name}, your Fire Safety Inspection Certificate ({fsic_number}) for {business_name} will expire on {expiration_date} ({countdown}). Please visit the Fire Station to process your renewal. Thank you.";

function isTauriRuntime(): boolean {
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

// Local storage / memory store when running in browser or Vitest
interface LocalStoreState {
  nextId: number;
  clients: ClientRecord[];
  history: RenewalHistoryEntry[];
  smsLogs: SmsLogEntry[];
  auditLogs: AuditLogEntry[];
  smsConfig: SmsConfig;
  subscription: SubscriptionStatus;
  stationLocation: string;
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

function createFreshStore(): LocalStoreState {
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
  };
}

let mockStore: LocalStoreState = createFreshStore();
const listeners = new Set<() => void>();

export function subscribeStateChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function notifyListeners() {
  listeners.forEach((cb) => cb());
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

export async function listAuditLogs(): Promise<AuditLogEntry[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<AuditLogEntry[]>("cmd_list_audit_logs");
  }
  return [...mockStore.auditLogs];
}

export function resetMockBackendState() {
  mockStore = createFreshStore();
  notifyListeners();
}

export async function listClients(
  filter: ClientFilter = {}
): Promise<ClientRecord[]> {
  if (isTauriRuntime()) {
    return tauriInvoke<ClientRecord[]>("cmd_list_clients", { filter });
  }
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
        if ((rec.certificate_type || "FSIC_BUSINESS").toUpperCase() !== certType) {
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
  if (!mockStore.subscription.is_pro_active) {
    throw new Error("PRO subscription required to edit or renew client records.");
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
  return mockStore.history.filter((h) => h.client_id === clientId);
}

export async function seedDemoClients(): Promise<number> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<number>("cmd_seed_demo_clients");
    notifyListeners();
    return res;
  }
  mockStore.clients = buildInitialClients();
  notifyListeners();
  return mockStore.clients.length;
}

export async function getSubscriptionStatus(): Promise<SubscriptionStatus> {
  if (isTauriRuntime()) {
    return tauriInvoke<SubscriptionStatus>("cmd_get_subscription_status");
  }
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
  return { ...mockStore.smsConfig };
}

export async function saveSmsConfig(config: SmsConfig): Promise<SmsConfig> {
  if (isTauriRuntime()) {
    const res = await tauriInvoke<SmsConfig>("cmd_save_sms_config", { config });
    notifyListeners();
    return res;
  }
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
  return [...mockStore.smsLogs];
}

export async function previewSpreadsheet(
  pathOrContent: string
): Promise<ImportPreview> {
  if (isTauriRuntime()) {
    return tauriInvoke<ImportPreview>("cmd_preview_spreadsheet", {
      path: pathOrContent,
    });
  }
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
      record_number: getCol(r, mapping.record_number) || `#0${mockStore.nextId}`,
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

export async function exportClientsCsv(
  path: string = "BFP_FSAssist_Export.csv",
  filter?: ClientFilter
): Promise<number> {
  if (isTauriRuntime()) {
    return tauriInvoke<number>("cmd_export_csv", { path, filter });
  }
  const records = await listClients(filter || {});
  return records.length;
}

export async function exportClientsXlsx(
  path: string = "BFP_FSIC_Report.xlsx",
  filter?: ClientFilter
): Promise<number> {
  if (isTauriRuntime()) {
    return tauriInvoke<number>("cmd_export_xlsx", { path, filter });
  }
  const records = await listClients(filter || {});
  return records.length;
}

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


