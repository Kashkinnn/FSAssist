import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Lock,
  MessageSquareText,
  Radio,
  Save,
  Send,
  Smartphone,
  Usb,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Textarea,
  useToast,
} from "../components/ui";
import {
  getDue30dClients,
  getSmsConfig,
  getSubscriptionStatus,
  listSmsLogs,
  renderSmsTemplate,
  saveSmsConfig,
  sendBatchSms,
  sendSingleSms,
  subscribeStateChange,
} from "../lib/api";
import {
  ClientRecord,
  SmsConfig,
  SmsLogEntry,
  SmsTransportMode,
  SubscriptionStatus,
} from "../types";

export function SmsPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [config, setConfig] = useState<SmsConfig | null>(null);
  const [dueClients, setDueClients] = useState<ClientRecord[]>([]);
  const [logs, setLogs] = useState<SmsLogEntry[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );
  const [sending, setSending] = useState(false);

  const loadSmsState = async () => {
    const [cfg, due, smsLogs, sub] = await Promise.all([
      getSmsConfig(),
      getDue30dClients(),
      listSmsLogs(),
      getSubscriptionStatus(),
    ]);
    setConfig(cfg);
    setDueClients(due);
    setLogs(smsLogs);
    setSubscription(sub);
  };

  useEffect(() => {
    loadSmsState();
    return subscribeStateChange(() => {
      loadSmsState();
    });
  }, []);

  if (!config) return null;

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSmsConfig(config);
    pushToast("success", "Saved SMS hardware transport and template settings.");
  };

  const handleSendBatch = async () => {
    if (!subscription?.is_pro_active) {
      pushToast(
        "error",
        "Pro subscription required to run batch Auto-Texting."
      );
      navigate("/subscription");
      return;
    }
    setSending(true);
    try {
      const res = await sendBatchSms();
      pushToast(
        "success",
        `Dispatched ${res.sent_count} 1-month reminder text(s) (${res.failed_count} failed).`
      );
      await loadSmsState();
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const previewClient: ClientRecord = dueClients[0] || {
    id: 0,
    record_number: "#041",
    id_number: "ID-2025-881",
    business_name: "Metro Hardware Corp.",
    owner_name: "Roberto Lim",
    mobile_number: "09185550199",
    io_date_issued: "2025-12-08",
    notice_of_fsi: "Comply-FSI",
    inspection_team: "FO2 Dizon",
    fsic_number: "FSIC-25-0218",
    fsic_date_issued: "2025-12-12",
    expiration_date: "2026-12-12",
    reminder_status: "PENDING",
    last_reminded_at: null,
    notes: "",
    days_left: 17,
    countdown_badge: "2 weeks, 3 days left",
    expiry_bucket: "ExpiringSoon30d",
    created_at: "",
    updated_at: "",
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold text-fg">
            Auto-Texting Engine &amp; Station SIM Hardware Setup
          </h1>
          <p className="text-xs text-muted">
            Option A Local Transport — Uses the fire station&apos;s own
            unli-text SIM via Android Phone Bridge or USB GSM Modem
          </p>
        </div>

        <Button
          variant="primary"
          disabled={sending || dueClients.length === 0}
          onClick={handleSendBatch}
        >
          <Send className="h-4 w-4" />
          <span>Send Due 1-Month Reminders ({dueClients.length})</span>
          {!subscription?.is_pro_active && <Lock className="h-3.5 w-3.5" />}
        </Button>
      </div>

      {!subscription?.is_pro_active && (
        <Card className="border-warn/40 bg-warn/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="flex items-center gap-1.5 font-bold text-fg">
                <Lock className="h-3.5 w-3.5 text-warn" />
                <span>Auto-Texting is Locked on the Free Base Tier</span>
              </div>
              <p className="mt-0.5 text-muted">
                You can configure your SMS template and hardware below, then
                activate your station&apos;s monthly Pro license key to dispatch
                automated 1-month renewal reminders.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate("/subscription")}
            >
              Activate Pro License
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Hardware Transport & Template Form */}
        <Card>
          <h2 className="font-display text-sm font-bold text-fg">
            1. Local SIM Hardware Transport &amp; Message Template
          </h2>
          <form onSubmit={handleSaveConfig} className="mt-3 space-y-4 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-fg">
                Hardware Connection Mode (Option A: Local Unli-Text SIM)
              </label>
              <Select
                value={config.mode}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    mode: e.target.value as SmsTransportMode,
                  })
                }
              >
                <option value="Simulator">
                  Simulator / Dry-Run Mode (Test offline without hardware)
                </option>
                <option value="AndroidHttpBridge">
                  Station Android Phone — Local Wi-Fi / USB HTTP Gateway App
                </option>
                <option value="AndroidAdb">
                  Station Android Phone — Direct USB Cable (ADB Bridge)
                </option>
                <option value="GsmSerial">
                  USB GSM SIM Dongle — Serial COM / ttyUSB (AT+CMGS)
                </option>
              </Select>
            </div>

            {config.mode === "AndroidHttpBridge" && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface-2/50 p-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-fg">
                    Phone Local Gateway URL
                  </label>
                  <Input
                    value={config.android_bridge_url}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        android_bridge_url: e.target.value,
                      })
                    }
                    placeholder="http://192.168.1.50:8082/message"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-fg">
                    Auth Token (Optional)
                  </label>
                  <Input
                    value={config.android_bridge_token}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        android_bridge_token: e.target.value,
                      })
                    }
                    placeholder="Traccar / Local Gateway token"
                  />
                </div>
              </div>
            )}

            {config.mode === "GsmSerial" && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-surface-2/50 p-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-fg">
                    Serial COM / tty Port
                  </label>
                  <Input
                    value={config.gsm_port}
                    onChange={(e) =>
                      setConfig({ ...config, gsm_port: e.target.value })
                    }
                    placeholder="COM3 or /dev/ttyUSB0"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-fg">
                    Baud Rate
                  </label>
                  <Input
                    type="number"
                    value={config.gsm_baud}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        gsm_baud: Number(e.target.value) || 115200,
                      })
                    }
                  />
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-semibold text-fg">
                  1-Month Renewal SMS Template
                </label>
                <span className="text-[11px] text-muted">
                  Tags: {"{owner_name}"}, {"{business_name}"},{" "}
                  {"{fsic_number}"}, {"{expiration_date}"}, {"{countdown}"}
                </span>
              </div>
              <Textarea
                rows={4}
                value={config.template}
                onChange={(e) =>
                  setConfig({ ...config, template: e.target.value })
                }
              />
            </div>

            <div className="rounded-lg border border-border bg-surface-2/60 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                Live Message Preview ({previewClient.business_name})
              </div>
              <p className="mt-1 text-xs text-fg">
                {renderSmsTemplate(config.template, previewClient)}
              </p>
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3">
              <label className="flex items-center gap-2 font-medium text-fg">
                <input
                  type="checkbox"
                  checked={config.auto_send_enabled}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      auto_send_enabled: e.target.checked,
                    })
                  }
                />
                <span>
                  Auto-send in background when client enters 30-day window (5s
                  SIM fair-use throttle)
                </span>
              </label>
              <Button type="submit" size="sm">
                <Save className="h-3.5 w-3.5" />
                <span>Save Settings</span>
              </Button>
            </div>
          </form>
        </Card>

        {/* Due 1-Month Queue */}
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-fg">
              2. Clients Currently Due for 1-Month Reminder ({dueClients.length}
              )
            </h2>
            <Badge variant="warn">≤ 30 Days Left</Badge>
          </div>
          <p className="mt-1 text-xs text-muted">
            Clients who already received their 1-month reminder for their
            current expiration cycle are automatically excluded to prevent
            duplicate texts.
          </p>

          {dueClients.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-success" />
              All clients in the 1-month renewal window have been reminded for
              this cycle.
            </div>
          ) : (
            <div className="mt-3 space-y-2.5">
              {dueClients.map((client) => (
                <div
                  key={client.id}
                  className="flex items-center justify-between rounded-lg border border-border bg-surface-2/40 p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-fg">
                      {client.business_name}{" "}
                      <span className="text-muted">({client.fsic_number})</span>
                    </div>
                    <div className="text-muted">
                      Owner: {client.owner_name} • Phone:{" "}
                      {client.mobile_number || "Missing number"} •{" "}
                      <span className="font-semibold text-warn">
                        {client.countdown_badge}
                      </span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={async () => {
                      if (!subscription?.is_pro_active) {
                        navigate("/subscription");
                        return;
                      }
                      try {
                        await sendSingleSms(client.id);
                        pushToast(
                          "success",
                          `Sent 1-month reminder to ${client.owner_name}`
                        );
                        await loadSmsState();
                      } catch (err) {
                        pushToast("error", (err as Error).message);
                      }
                    }}
                  >
                    <Send className="h-3 w-3" />
                    <span>Send Now</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* SMS Dispatch Audit Logs */}
      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-fg">
            3. Local SMS Dispatch Audit Log ({logs.length})
          </h2>
          <div className="flex items-center gap-2 text-xs text-muted">
            <Smartphone className="h-3.5 w-3.5" />
            <Usb className="h-3.5 w-3.5" />
            <Radio className="h-3.5 w-3.5" />
            <span>Deduplicated per FSIC expiration cycle</span>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            No SMS messages dispatched yet in this session.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 text-muted">
                  <th className="p-2">Status</th>
                  <th className="p-2">Recipient</th>
                  <th className="p-2">Trigger / Transport</th>
                  <th className="p-2">Message Body</th>
                  <th className="p-2">Cycle Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2">
                      <Badge
                        variant={log.status === "SENT" ? "success" : "danger"}
                      >
                        {log.status}
                      </Badge>
                    </td>
                    <td className="p-2 font-mono">{log.recipient_number}</td>
                    <td className="p-2 text-muted">
                      {log.trigger_type} • {log.transport_used}
                    </td>
                    <td className="p-2 max-w-md truncate">
                      {log.message_body}
                      {log.error_message && (
                        <div className="text-danger">{log.error_message}</div>
                      )}
                    </td>
                    <td className="p-2 text-muted">
                      {log.cycle_expiration_date}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
