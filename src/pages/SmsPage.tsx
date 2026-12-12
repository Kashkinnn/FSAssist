import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Lock,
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
    pushToast("success", "Saved SMS hardware and message template settings.");
  };

  const handleSendBatch = async () => {
    if (!subscription?.is_pro_active) {
      pushToast(
        "error",
        "Pro subscription required to send batch SMS reminders."
      );
      navigate("/subscription");
      return;
    }
    setSending(true);
    try {
      const res = await sendBatchSms();
      pushToast(
        "success",
        `Sent ${res.sent_count} reminder text(s) (${res.failed_count} failed).`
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-fg">
            SMS Reminders &amp; Station SIM Setup
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Send 30-day renewal reminders using your fire station&apos;s own
            SIM via Android Phone Bridge or USB GSM Modem
          </p>
        </div>

        <Button
          variant="primary"
          disabled={sending || dueClients.length === 0}
          onClick={handleSendBatch}
        >
          <Send className="h-4 w-4" />
          <span>Send Due Texts ({dueClients.length})</span>
          {!subscription?.is_pro_active && <Lock className="h-3.5 w-3.5" />}
        </Button>
      </div>

      {!subscription?.is_pro_active && (
        <Card className="border-warn/40 bg-warn/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <div className="flex items-center gap-2 font-bold text-fg">
                <Lock className="h-4 w-4 text-warn" />
                <span>Automated SMS Reminders Require Pro</span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Configure your SMS hardware and message template below, then
                activate your station&apos;s monthly Pro key to send reminders.
              </p>
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate("/subscription")}
            >
              View Subscription
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-display text-base font-bold text-fg">
            1. Hardware Connection &amp; Message Template
          </h2>
          <form onSubmit={handleSaveConfig} className="mt-4 space-y-4 text-sm">
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                Station SIM Connection Mode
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
                  Simulator Mode (Test offline without hardware)
                </option>
                <option value="AndroidHttpBridge">
                  Android Phone — Local Wi-Fi / USB Gateway App
                </option>
                <option value="AndroidAdb">
                  Android Phone — Direct USB Cable (ADB)
                </option>
                <option value="GsmSerial">
                  USB GSM SIM Modem — Serial Port (COM / ttyUSB)
                </option>
              </Select>
            </div>

            {config.mode === "AndroidHttpBridge" && (
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-2/50 p-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-fg">
                    Phone Gateway URL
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
                  <label className="mb-1 block text-xs font-semibold text-fg">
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
                    placeholder="Local gateway token"
                  />
                </div>
              </div>
            )}

            {config.mode === "GsmSerial" && (
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-2/50 p-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-fg">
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
                  <label className="mb-1 block text-xs font-semibold text-fg">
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
              <div className="mb-1 flex flex-wrap items-center justify-between gap-1">
                <label className="text-xs font-semibold text-fg">
                  30-Day Renewal Message Template
                </label>
                <span className="text-xs text-muted">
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

            <div className="rounded-xl border border-border bg-surface-2/60 p-3.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Message Preview ({previewClient.business_name})
              </div>
              <p className="mt-1 text-sm text-fg">
                {renderSmsTemplate(config.template, previewClient)}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3.5">
              <label className="flex items-center gap-2 text-xs font-medium text-fg">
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
                  Automatically text due records when open (5-second SIM delay)
                </span>
              </label>
              <Button type="submit">
                <Save className="h-4 w-4" />
                <span>Save Settings</span>
              </Button>
            </div>
          </form>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-fg">
              2. Due for 30-Day Reminder ({dueClients.length})
            </h2>
            <Badge variant="warn">30 Days or Less</Badge>
          </div>
          <p className="mt-1 text-sm text-muted">
            Records that already received a reminder for their current cycle are
            automatically skipped to avoid duplicate texts.
          </p>

          {dueClients.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-success" />
              All records in the 30-day window have been reminded for this
              cycle.
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {dueClients.map((client) => (
                <div
                  key={client.id}
                  className="flex items-center justify-between rounded-xl border border-border bg-surface-2/40 p-3.5 text-sm"
                >
                  <div>
                    <div className="font-bold text-fg">
                      {client.business_name}{" "}
                      <span className="font-normal text-muted">
                        ({client.fsic_number})
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-muted">
                      {client.owner_name} •{" "}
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
                          `Sent reminder text to ${client.owner_name}`
                        );
                        await loadSmsState();
                      } catch (err) {
                        pushToast("error", (err as Error).message);
                      }
                    }}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Send Text</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-fg">
            3. Sent SMS History ({logs.length})
          </h2>
          <div className="flex items-center gap-2 text-xs text-muted">
            <Smartphone className="h-3.5 w-3.5" />
            <Usb className="h-3.5 w-3.5" />
            <Radio className="h-3.5 w-3.5" />
            <span>One automatic reminder per renewal cycle</span>
          </div>
        </div>

        {logs.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">
            No SMS messages sent yet.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-2/60 text-xs font-semibold uppercase tracking-wider text-muted">
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Recipient</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5">Message</th>
                  <th className="px-3 py-2.5">Cycle Expiry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-3 py-2.5">
                      <Badge
                        variant={log.status === "SENT" ? "success" : "danger"}
                      >
                        {log.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs">
                      {log.recipient_number}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted">
                      {log.trigger_type} • {log.transport_used}
                    </td>
                    <td className="max-w-md truncate px-3 py-2.5 text-xs">
                      {log.message_body}
                      {log.error_message && (
                        <div className="text-danger">{log.error_message}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted">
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
