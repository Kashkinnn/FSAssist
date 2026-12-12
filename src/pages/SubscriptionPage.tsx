import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  useToast,
} from "../components/ui";
import {
  activateDemoProLicense,
  activateLicenseKey,
  getSubscriptionStatus,
  subscribeStateChange,
} from "../lib/api";
import { SubscriptionStatus } from "../types";

export function SubscriptionPage() {
  const { pushToast } = useToast();
  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [licenseInput, setLicenseInput] = useState("");
  const [stationNameInput] = useState("BFP Central Fire Station");
  const [trialPopupExpiry, setTrialPopupExpiry] = useState<string | null>(null);

  const loadStatus = async () => {
    const s = await getSubscriptionStatus();
    setStatus(s);
  };

  useEffect(() => {
    loadStatus();
    return subscribeStateChange(loadStatus);
  }, []);

  const handleActivateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await activateLicenseKey(licenseInput);
      setStatus(updated);
      setLicenseInput("");
      pushToast(
        "success",
        `Activated Pro subscription for ${updated.station_name}.`
      );
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleActivateTrial = async () => {
    try {
      const updated = await activateDemoProLicense(stationNameInput);
      setStatus(updated);
      setTrialPopupExpiry(updated.expires_at || "30 days from today");
      pushToast(
        "success",
        `30-day free trial activated until ${updated.expires_at}.`
      );
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  if (!status) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-fg">
          Subscription &amp; License Key
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          Offline monthly license activation — works without cloud servers
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {status.is_pro_active ? (
                <ShieldCheck className="h-5 w-5 text-success" />
              ) : (
                <Lock className="h-5 w-5 text-warn" />
              )}
              <h2 className="font-display text-base font-bold text-fg">
                Current Plan: {status.tier}
              </h2>
            </div>
            <Badge variant={status.is_pro_active ? "success" : "warn"}>
              {status.is_pro_active ? "PRO Active" : status.status_state}
            </Badge>
          </div>

          <p className="text-sm text-muted">{status.message}</p>

          <div className="rounded-xl border border-border bg-surface-2/60 p-3.5 text-sm">
            <div className="text-xs font-semibold text-muted">
              Station Installation ID (Share this ID when requesting a monthly
              key)
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <code className="font-mono text-sm font-bold text-fg">
                {status.install_id}
              </code>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(status.install_id);
                  pushToast("info", `Copied ${status.install_id}`);
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy ID</span>
              </Button>
            </div>
          </div>

          <form
            onSubmit={handleActivateKey}
            className="space-y-3 border-t border-border pt-4 text-sm"
          >
            <label className="block text-xs font-semibold text-fg">
              Monthly Pro License Key (FSA-PRO-...)
            </label>
            <Input
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              placeholder="FSA-PRO-eyJzdGF0aW9uIjoiQkZQIENlbnRyYWwi..."
              className="font-mono text-xs"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="submit" disabled={!licenseInput.trim()}>
                <KeyRound className="h-4 w-4" />
                <span>Activate Key</span>
              </Button>

              {!status.trial_used && !status.is_pro_active && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleActivateTrial}
                >
                  <Sparkles className="h-4 w-4 text-warn" />
                  <span>Start 30-Day Free Trial</span>
                </Button>
              )}
            </div>
          </form>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="font-display text-base font-bold text-fg">
            What&apos;s Included in Each Plan
          </h2>
          <div className="space-y-3 text-sm">
            <div className="rounded-xl border border-border p-3.5">
              <div className="font-bold text-fg">
                Always Free (Never Locked, Even If Pro Expires)
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-muted">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  <span>View and search all existing station records</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  <span>30-day renewal countdown alerts on screen</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  <span>
                    Export records to .CSV and formatted Excel (.XLSX)
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-accent/30 bg-accent/5 p-3.5">
              <div className="flex items-center gap-2 font-bold text-fg">
                <Lock className="h-4 w-4 text-accent" />
                <span>Monthly Pro Features</span>
              </div>
              <ul className="mt-2 space-y-1.5 text-xs text-muted">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
                  <span>Add new records, edit details, and renew permits</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
                  <span>Import Excel (.xlsx) and .CSV station spreadsheets</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-accent" />
                  <span>
                    Automated 30-day SMS reminders via station Android phone or
                    USB GSM modem
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </Card>
      </div>

      <Modal
        open={Boolean(trialPopupExpiry)}
        onClose={() => setTrialPopupExpiry(null)}
        windowTitle="30-Day Free Trial"
        title="Free Trial Activated"
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/10 p-3.5 text-fg">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
            <div>
              <p className="font-semibold text-fg">
                Your 30-day free trial is now activated.
              </p>
              <p className="mt-1 text-xs text-muted">
                Pro features remain active until{" "}
                <span className="font-semibold text-fg">
                  {trialPopupExpiry}
                </span>
                .
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => setTrialPopupExpiry(null)}
            >
              Start Using FSAssist
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
