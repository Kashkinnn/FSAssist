import React, { useEffect, useState } from "react";
import { CheckCircle2, Copy, KeyRound, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { Badge, Button, Card, Input, Modal, useToast } from "../components/ui";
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
      pushToast("success", `Activated Pro subscription for ${updated.station_name}!`);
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
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-lg font-bold text-fg">
          Monthly Subscription &amp; Offline License Activation
        </h1>
        <p className="text-xs text-muted">
          100% Offline Ed25519 Signed Monthly License Verification — No Cloud
          Database Required
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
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
              {status.is_pro_active ? "PRO ACTIVE" : status.status_state}
            </Badge>
          </div>

          <p className="text-xs text-muted">{status.message}</p>

          <div className="rounded-xl border border-border bg-surface-2/60 p-3 text-xs">
            <div className="font-semibold text-muted">
              Station Installation ID (Send this when renewing your monthly key)
            </div>
            <div className="mt-1 flex items-center justify-between">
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

          <form onSubmit={handleActivateKey} className="space-y-3 border-t border-border pt-3 text-xs">
            <label className="block font-semibold text-fg">
              Enter Monthly Signed License Key (FSA-PRO-...)
            </label>
            <Input
              value={licenseInput}
              onChange={(e) => setLicenseInput(e.target.value)}
              placeholder="FSA-PRO-eyJzdGF0aW9uIjoiQkZQIENlbnRyYWwi..."
              className="font-mono text-xs"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button type="submit" size="sm" disabled={!licenseInput.trim()}>
                <KeyRound className="h-3.5 w-3.5" />
                <span>Activate License Key</span>
              </Button>

              {!status.trial_used && !status.is_pro_active && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={handleActivateTrial}
                >
                  <Sparkles className="h-3.5 w-3.5 text-warn" />
                  <span>Activate 30-Day Free Trial</span>
                </Button>
              )}
            </div>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="font-display text-sm font-bold text-fg">
            Free Base Tier vs. Monthly Pro Subscription
          </h2>
          <div className="space-y-2 text-xs">
            <div className="rounded-lg border border-border p-3">
              <div className="font-bold text-fg">
                Always Available (Even if Subscription Expires)
              </div>
              <ul className="mt-1.5 space-y-1 text-muted">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  <span>
                    Read-Only Client Registry Viewing &amp; Instant Search
                  </span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  <span>
                    On-screen 1-Month (30-Day) Renewal Countdown Radar
                  </span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  <span>
                    Full Excel (.XLSX) &amp; Raw .CSV Data Export (Unblocked)
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-accent/30 bg-accent/5 p-3">
              <div className="flex items-center gap-1.5 font-bold text-fg">
                <Lock className="h-3.5 w-3.5 text-accent" />
                <span>Monthly Pro Subscription Features (PRO)</span>
              </div>
              <ul className="mt-1.5 space-y-1 text-muted">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-accent" />
                  <span>
                    <strong>Add New Clients &amp; Edit / Renew Records</strong>
                  </span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-accent" />
                  <span>
                    <strong>Import Excel (.xlsx / .csv) Spreadsheets</strong>
                  </span>
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-accent" />
                  <span>
                    <strong>1-Month Auto-Texting Engine</strong> via Station
                    Unli-Text SIM (Android Phone Bridge &amp; USB GSM Modem)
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
        title="Congratulations!"
      >
        <div className="space-y-4 text-xs">
          <div className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success/10 p-3.5 text-fg">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
            <div>
              <p className="text-sm font-semibold text-fg">
                Congratulations! Your 30-day free trial is now activated.
              </p>
              <p className="mt-1 text-muted">
                Expiry will be on{" "}
                <span className="font-semibold text-fg">
                  {trialPopupExpiry}
                </span>
                . FSAssist will automatically remind you when there is 1 week
                left before expiration.
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              size="sm"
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
