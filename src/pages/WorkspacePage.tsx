import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  History,
  Lock,
  MapPin,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Warehouse,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  useToast,
} from "../components/ui";
import { ClientModal } from "../components/ClientModal";
import { ClientProfileModal } from "../components/ClientProfileModal";
import { RenewModal } from "../components/RenewModal";
import { HistoryModal } from "../components/HistoryModal";
import {
  createClient,
  deleteClient,
  getSmsConfig,
  getSubscriptionStatus,
  listClients,
  renewClient,
  seedDemoClients,
  sendBatchSms,
  sendSingleSms,
  subscribeStateChange,
  updateClient,
} from "../lib/api";
import {
  CertificateType,
  ClientInput,
  ClientRecord,
  RenewClientInput,
  SubscriptionStatus,
} from "../types";

const WORKSPACE_META: Record<
  string,
  { title: string; subtitle: string; icon: typeof Building2 }
> = {
  FSIC_BUSINESS: {
    title: "FSIC for Business — Inspection & 1-Month Renewal Workspace",
    subtitle:
      "Local SQLite Storage • Annual Business FSIC 1-Month (30-Day) Expiration Radar & Unli-Text Dispatches",
    icon: Building2,
  },
  FSIC_OCCUPANCY: {
    title: "FSIC for Occupancy — Inspection & Renewal Workspace",
    subtitle:
      "Local SQLite Storage • Occupancy Fire Safety Inspection Certificates & 1-Month Renewal Radar",
    icon: Warehouse,
  },
  FSEC: {
    title: "FSEC — Fire Safety Evaluation Clearance Workspace",
    subtitle:
      "Local SQLite Storage • Building Plan Fire Safety Evaluation Clearances & Inspection Tracking",
    icon: FileCheck2,
  },
};

export function WorkspacePage({
  certificateType = "FSIC_BUSINESS",
}: {
  certificateType?: CertificateType;
}) {
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [allClients, setAllClients] = useState<ClientRecord[]>([]);
  const [filteredClients, setFilteredClients] = useState<ClientRecord[]>([]);
  const [attentionCounts, setAttentionCounts] = useState<Record<string, number>>(
    {}
  );
  const [search, setSearch] = useState("");
  const [activeBucket, setActiveBucket] = useState<string>("ALL");
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );

  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [profileTarget, setProfileTarget] = useState<ClientRecord | null>(null);
  const [renewTarget, setRenewTarget] = useState<ClientRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ClientRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ClientRecord | null>(null);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [radarCollapsed, setRadarCollapsed] = useState(false);
  const [showOverdueInRadar, setShowOverdueInRadar] = useState(false);

  const loadData = async () => {
    const [allAcrossStation, all, filtered, sub, smsCfg] = await Promise.all([
      listClients({}),
      listClients({ certificate_type: certificateType }),
      listClients({
        search,
        bucket: activeBucket,
        certificate_type: certificateType,
      }),
      getSubscriptionStatus(),
      getSmsConfig(),
    ]);
    const counts: Record<string, number> = {
      FSIC_BUSINESS: 0,
      FSIC_OCCUPANCY: 0,
      FSEC: 0,
    };
    for (const c of allAcrossStation) {
      if (
        c.expiry_bucket === "ExpiringSoon30d" ||
        c.expiry_bucket === "Overdue"
      ) {
        const key = (c.certificate_type || "FSIC_BUSINESS").toUpperCase();
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    setAttentionCounts(counts);
    setAllClients(all);
    setFilteredClients(filtered);
    setSubscription(sub);
    if (profileTarget) {
      const refreshed = all.find((c) => c.id === profileTarget.id);
      if (refreshed) setProfileTarget(refreshed);
    }
    if (
      smsCfg.auto_send_enabled &&
      sub.is_pro_active &&
      all.some(
        (c) =>
          c.expiry_bucket === "ExpiringSoon30d" &&
          c.reminder_status !== "SENT_30D"
      )
    ) {
      await sendBatchSms();
    }
  };

  useEffect(() => {
    loadData();
  }, [search, activeBucket, certificateType]);

  useEffect(() => {
    return subscribeStateChange(() => {
      loadData();
    });
  }, [search, activeBucket, certificateType]);

  const expiring30d = allClients.filter(
    (c) => c.expiry_bucket === "ExpiringSoon30d"
  );
  const overdueList = allClients.filter((c) => c.expiry_bucket === "Overdue");
  const pendingFsicList = allClients.filter(
    (c) => c.expiry_bucket === "PendingFsic"
  );
  const dueForSms = expiring30d.filter((c) => c.reminder_status !== "SENT_30D");
  const radarItems = showOverdueInRadar
    ? [...overdueList, ...expiring30d]
    : expiring30d;

  const meta =
    WORKSPACE_META[certificateType] || WORKSPACE_META.FSIC_BUSINESS;

  const handleSaveClient = async (input: ClientInput) => {
    if (editingClient) {
      await updateClient(editingClient.id, input);
      pushToast("success", `Updated ${input.business_name}`);
    } else {
      await createClient(input);
      pushToast("success", `Added ${input.business_name}`);
    }
    await loadData();
  };

  const handleRenew = async (id: number, input: RenewClientInput) => {
    const updated = await renewClient(id, input);
    pushToast(
      "success",
      `Renewed ${updated.business_name} until ${updated.expiration_date}`
    );
    await loadData();
  };

  const handleSendSingleSms = async (client: ClientRecord) => {
    if (!subscription?.is_pro_active) {
      setPaywallOpen(true);
      return;
    }
    try {
      const log = await sendSingleSms(client.id);
      if (log.status === "SENT") {
        pushToast(
          "success",
          `1-Month Reminder SMS sent to ${client.owner_name} (${client.mobile_number})`
        );
      } else {
        pushToast("error", `SMS failed: ${log.error_message}`);
      }
      await loadData();
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleBatchAutoText = async () => {
    if (!subscription?.is_pro_active) {
      setPaywallOpen(true);
      return;
    }
    if (dueForSms.length === 0) {
      pushToast(
        "info",
        "All clients in the 1-month window have already been reminded for this cycle."
      );
      return;
    }
    try {
      const res = await sendBatchSms();
      pushToast(
        "success",
        `Dispatched ${res.sent_count} 1-month reminder text(s) via station SIM.`
      );
      await loadData();
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const getBucketBadgeVariant = (bucket: ClientRecord["expiry_bucket"]) => {
    switch (bucket) {
      case "Overdue":
        return "danger";
      case "ExpiringSoon30d":
        return "warn";
      case "Valid":
        return "success";
      default:
        return "neutral";
    }
  };

  return (
    <div className="space-y-5">
      {/* Command Workspace Switcher Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              to: "/",
              code: "FSIC_BUSINESS",
              label: "FSIC for Business",
              icon: Building2,
            },
            {
              to: "/fsic-occupancy",
              code: "FSIC_OCCUPANCY",
              label: "FSIC for Occupancy",
              icon: Warehouse,
            },
            {
              to: "/fsec",
              code: "FSEC",
              label: "FSEC",
              icon: FileCheck2,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = certificateType === tab.code;
            return (
              <Link
                key={tab.code}
                to={tab.to}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-accent text-accent-fg"
                    : "bg-surface-2 text-fg hover:bg-border/60"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>
                  {tab.label}
                  {(attentionCounts[tab.code] || 0) > 0
                    ? ` (${attentionCounts[tab.code]})`
                    : ""}
                </span>
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate("/excel")}
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Import / Export Excel</span>
          </Button>
          <Button variant="warn" size="sm" onClick={handleBatchAutoText}>
            <MessageSquareText className="h-4 w-4" />
            <span>Auto-Text Due ({dueForSms.length})</span>
            {!subscription?.is_pro_active && <Lock className="h-3.5 w-3.5" />}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              if (!subscription?.is_pro_active) {
                setPaywallOpen(true);
                return;
              }
              setEditingClient(null);
              setClientModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>New Client Record</span>
            {!subscription?.is_pro_active && <Lock className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {/* Workspace Heading */}
      <div>
        <h1 className="font-display text-lg font-bold text-fg">{meta.title}</h1>
        <p className="text-xs text-muted">{meta.subtitle}</p>
      </div>

      {/* Mandatory 1-Month Renewal Countdown Radar */}
      <Card className="border-l-4 border-l-warn bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-warn" />
            <h2 className="font-display text-sm font-bold text-fg">
              Mandatory 1-Month Renewal Countdown (30 Days or Less)
            </h2>
            <Badge variant="warn">{expiring30d.length} Nearing Deadline</Badge>
            {overdueList.length > 0 && (
              <Badge variant="danger">{overdueList.length} Overdue</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowOverdueInRadar((v) => !v)}
            >
              {showOverdueInRadar ? "Hide Overdue" : "Show Overdue"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setRadarCollapsed((v) => !v)}
            >
              {radarCollapsed ? "Expand Radar" : "Collapse"}
            </Button>
          </div>
        </div>

        {!radarCollapsed &&
          (radarItems.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted">
              No client certificates in this workspace are expiring within the
              next 30 days.
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
              {radarItems.map((client) => (
                <div
                  key={client.id}
                  className="flex flex-col justify-between rounded-xl border border-warn/30 bg-warn/5 p-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setProfileTarget(client)}
                        className="text-left font-display text-sm font-bold text-fg hover:text-accent hover:underline"
                      >
                        {client.business_name}
                      </button>
                      <Badge variant="warn">{client.countdown_badge}</Badge>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      <div>
                        <span className="font-medium text-fg">
                          {client.fsic_number || "No FSIC #"}
                        </span>{" "}
                        • Owner: {client.owner_name} •{" "}
                        <span>{client.occupancy_type || "Business"}</span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <Phone className="h-3 w-3" />
                        <span>{client.mobile_number || "No mobile number"}</span>
                        <span>• Exp: {client.expiration_date}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        client.reminder_status === "SENT_30D"
                          ? "text-success"
                          : "text-warn"
                      }`}
                    >
                      {client.reminder_status === "SENT_30D" ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>1-Month SMS Sent</span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3.5 w-3.5" />
                          <span>Pending 1-Month SMS</span>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleSendSingleSms(client)}
                      >
                        <Send className="h-3 w-3" />
                        <span>Text</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          if (!subscription?.is_pro_active) {
                            setPaywallOpen(true);
                            return;
                          }
                          setRenewTarget(client);
                        }}
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Renew</span>
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ))}
      </Card>

      {/* Main Client Registry CRUD & Search Table */}
      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Business, Owner, FSIC #, ID #, Address, Occupancy Type, or Inspection Team..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "ALL", label: `All (${allClients.length})` },
              {
                id: "EXPIRING_30D",
                label: `Nearing Expiry ≤1 Mo (${expiring30d.length})`,
              },
              { id: "OVERDUE", label: `Overdue (${overdueList.length})` },
              {
                id: "VALID",
                label: `Valid >1 Mo (${
                  allClients.filter((c) => c.expiry_bucket === "Valid").length
                })`,
              },
              {
                id: "PENDING_FSIC",
                label: `Pending FSIC (${pendingFsicList.length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveBucket(tab.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  activeBucket === tab.id
                    ? "bg-accent text-accent-fg"
                    : "bg-surface-2 text-fg hover:bg-border/60"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredClients.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<AlertCircle className="h-8 w-8" />}
              title="No matching client records"
              description="Add a new BFP client record, import an existing station Excel file, or load sample station records."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await seedDemoClients();
                    await loadData();
                  }}
                >
                  Load Sample BFP Station Records
                </Button>
              }
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 text-muted">
                  <th className="p-2.5 font-semibold">No. / ID Number</th>
                  <th className="p-2.5 font-semibold">
                    Business, Occupancy &amp; Owner
                  </th>
                  <th className="p-2.5 font-semibold">
                    IO Date &amp; Notice of FSI
                  </th>
                  <th className="p-2.5 font-semibold">Inspection Team</th>
                  <th className="p-2.5 font-semibold">
                    FSIC # &amp; Date Issued
                  </th>
                  <th className="p-2.5 font-semibold">
                    Expiration &amp; Countdown
                  </th>
                  <th className="p-2.5 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredClients.map((client) => (
                  <tr
                    key={client.id}
                    className="transition-colors hover:bg-surface-2/40"
                  >
                    <td className="p-2.5 align-top">
                      <div className="font-bold text-fg">
                        {client.record_number}
                      </div>
                      <div className="text-muted">{client.id_number}</div>
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProfileTarget(client)}
                          className="text-left font-semibold text-fg hover:text-accent hover:underline"
                        >
                          {client.business_name}
                        </button>
                        <Badge variant="neutral">
                          {client.occupancy_type || "Business"}
                        </Badge>
                      </div>
                      <div className="text-muted">
                        {client.owner_name}
                        {client.mobile_number
                          ? ` • ${client.mobile_number}`
                          : ""}
                      </div>
                      {client.address && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span>{client.address}</span>
                        </div>
                      )}
                    </td>
                    <td className="p-2.5 align-top">
                      <div>IO: {client.io_date_issued || "—"}</div>
                      <div className="text-muted">
                        Notice: {client.notice_of_fsi || "—"}
                      </div>
                    </td>
                    <td className="p-2.5 align-top text-fg">
                      {client.inspection_team || "—"}
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="font-semibold text-fg">
                        {client.fsic_number || "—"}
                      </div>
                      <div className="text-muted">
                        Issued: {client.fsic_date_issued || "—"}
                      </div>
                    </td>
                    <td className="p-2.5 align-top">
                      <Badge
                        variant={getBucketBadgeVariant(client.expiry_bucket)}
                      >
                        {client.countdown_badge}
                      </Badge>
                      <div className="mt-1 text-[11px] text-muted">
                        Exp: {client.expiration_date || "—"} •{" "}
                        {client.reminder_status}
                      </div>
                    </td>
                    <td className="p-2.5 align-top">
                      <div className="flex flex-wrap items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Open Full Business Profile"
                          onClick={() => setProfileTarget(client)}
                        >
                          <Eye className="h-3.5 w-3.5 text-accent" />
                          <span>Profile</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Send SMS Reminder"
                          onClick={() => handleSendSingleSms(client)}
                        >
                          <Send className="h-3.5 w-3.5 text-accent" />
                          <span>Text</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Renew FSIC"
                          onClick={() => {
                            if (!subscription?.is_pro_active) {
                              setPaywallOpen(true);
                              return;
                            }
                            setRenewTarget(client);
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Renew</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Edit Record"
                          onClick={() => {
                            if (!subscription?.is_pro_active) {
                              setPaywallOpen(true);
                              return;
                            }
                            setEditingClient(client);
                            setClientModalOpen(true);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="View Renewal History"
                          onClick={() => setHistoryTarget(client)}
                        >
                          <History className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Delete Record"
                          onClick={() => setDeleteTarget(client)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Modals */}
      <ClientProfileModal
        open={Boolean(profileTarget)}
        onClose={() => setProfileTarget(null)}
        client={profileTarget}
        isProActive={Boolean(subscription?.is_pro_active)}
        onEdit={(c) => {
          setProfileTarget(null);
          if (!subscription?.is_pro_active) {
            setPaywallOpen(true);
            return;
          }
          setEditingClient(c);
          setClientModalOpen(true);
        }}
        onRenew={(c) => {
          setProfileTarget(null);
          if (!subscription?.is_pro_active) {
            setPaywallOpen(true);
            return;
          }
          setRenewTarget(c);
        }}
        onSendSms={(c) => {
          handleSendSingleSms(c);
        }}
        onRequirePro={() => {
          setProfileTarget(null);
          setPaywallOpen(true);
        }}
        onClientUpdated={loadData}
      />

      <ClientModal
        open={clientModalOpen}
        onClose={() => setClientModalOpen(false)}
        initialRecord={editingClient}
        defaultCertificateType={certificateType}
        onSave={handleSaveClient}
      />

      <RenewModal
        open={Boolean(renewTarget)}
        onClose={() => setRenewTarget(null)}
        client={renewTarget}
        onRenew={handleRenew}
      />

      <HistoryModal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        client={historyTarget}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete client record?"
        description={`Are you sure you want to permanently remove ${deleteTarget?.business_name}?`}
        confirmLabel="Delete Record"
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteClient(deleteTarget.id);
            pushToast("info", `Deleted ${deleteTarget.business_name}`);
            setDeleteTarget(null);
            await loadData();
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        open={paywallOpen}
        onClose={() => setPaywallOpen(false)}
        title="FSAssist Pro Subscription Required"
        description="Adding, editing, importing client records, and Auto-Texting require an active monthly Pro subscription."
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-fg">
            <div className="font-semibold">
              Unlock Client Record Editing, Excel Imports &amp; Auto-Texting
            </div>
            <p className="mt-1 text-muted">
              Viewing existing records, the 1-Month Countdown Radar, and
              exporting to .CSV or .XLSX are always free. Activate your
              station&apos;s monthly{" "}
              <code className="font-mono font-semibold text-fg">
                FSA-PRO-...
              </code>{" "}
              license key to add new clients, edit records, import spreadsheets,
              and dispatch automated SMS reminders.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPaywallOpen(false)}>
              Not Now
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setPaywallOpen(false);
                navigate("/subscription");
              }}
            >
              Go to Subscription &amp; Activate Pro
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
