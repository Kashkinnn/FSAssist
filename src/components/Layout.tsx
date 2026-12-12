import React, { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  MessageSquareText,
  Moon,
  Printer,
  RefreshCw,
  ScrollText,
  Settings,
  Sun,
  Warehouse,
} from "lucide-react";
import { TitleBar } from "./TitleBar";
import { AbsosAttribution } from "./AbsosAttribution";
import { useTheme } from "../theme";
import {
  countAttentionByCategory,
  getSmsConfig,
  getStationLocation,
  getSubscriptionStatus,
  listClients,
  subscribeStateChange,
} from "../lib/api";
import { AuthStatus, SmsConfig, SubscriptionStatus } from "../types";

const NAV_SECTIONS = [
  {
    group: "CERTIFICATES",
    items: [
      {
        to: "/",
        label: "Business Permits (FSIC)",
        certCode: "FSIC_BUSINESS",
        icon: Building2,
      },
      {
        to: "/fsic-occupancy",
        label: "Occupancy Permits",
        certCode: "FSIC_OCCUPANCY",
        icon: Warehouse,
      },
      {
        to: "/fsec",
        label: "Building Clearances (FSEC)",
        certCode: "FSEC",
        icon: FileCheck2,
      },
    ],
  },
  {
    group: "STATION TOOLS",
    items: [
      {
        to: "/sms",
        label: "SMS Reminders",
        icon: MessageSquareText,
        proBadge: true,
      },
      {
        to: "/excel",
        label: "Import & Export",
        icon: FileSpreadsheet,
      },
      {
        to: "/reports",
        label: "Print Reports",
        icon: Printer,
        proBadge: true,
      },
      {
        to: "/audit-logs",
        label: "Activity & Audit Logs",
        icon: ScrollText,
      },
    ],
  },
  {
    group: "ADMINISTRATION",
    items: [
      {
        to: "/subscription",
        label: "Subscription",
        icon: KeyRound,
      },
      {
        to: "/settings",
        label: "Settings & Account",
        icon: Settings,
      },
    ],
  },
];

export function Layout({
  authStatus,
  onLogout,
  onManualUpdateCheck,
  checkingUpdate = false,
  updateAvailableVersion = null,
  children,
}: {
  authStatus?: AuthStatus | null;
  onLogout?: () => void;
  onManualUpdateCheck?: () => void;
  checkingUpdate?: boolean;
  updateAvailableVersion?: string | null;
  children: React.ReactNode;
}) {
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );
  const [smsConfig, setSmsConfig] = useState<SmsConfig | null>(null);
  const [stationLocation, setStationLocation] = useState("Local Fire Station");
  const [attentionCounts, setAttentionCounts] = useState<
    Record<string, number>
  >({});
  const location = useLocation();
  const { resolvedTheme, setTheme } = useTheme();

  const refreshChromeState = async () => {
    try {
      const [sub, sms, loc, allClients] = await Promise.all([
        getSubscriptionStatus(),
        getSmsConfig(),
        getStationLocation(),
        listClients({}),
      ]);
      setSubscription(sub);
      setSmsConfig(sms);
      setStationLocation(loc);
      setAttentionCounts(countAttentionByCategory(allClients));
    } catch {
      // Ignore if mid-logout
    }
  };

  useEffect(() => {
    refreshChromeState();
    return subscribeStateChange(() => {
      refreshChromeState();
    });
  }, []);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bg text-fg">
      <TitleBar
        subscription={subscription}
        smsConfig={smsConfig}
        stationLocation={stationLocation}
        adminName={authStatus?.admin?.display_name || null}
      />

      {subscription?.is_pro_active &&
        subscription.days_remaining !== null &&
        subscription.days_remaining <= 7 && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-warn/30 bg-warn/15 px-5 py-2 text-xs text-fg print:hidden"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
              <span>
                <strong>Subscription Reminder:</strong>{" "}
                <strong>{subscription.days_remaining} day(s)</strong> remaining
                before your FSAssist Pro access expires on{" "}
                <strong>{subscription.expires_at}</strong>.
              </span>
            </div>
            <Link
              to="/subscription"
              className="shrink-0 rounded-lg bg-warn px-3 py-1 text-xs font-semibold text-white hover:opacity-95"
            >
              Renew Subscription
            </Link>
          </div>
        )}

      <div className="flex flex-1 overflow-hidden">
        {/* Persistent Left Sidebar (Option A) */}
        <aside className="flex w-64 shrink-0 flex-col justify-between border-r border-border bg-surface print:hidden">
          <nav
            aria-label="Main Navigation"
            className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
          >
            {NAV_SECTIONS.map((sec) => (
              <div key={sec.group}>
                <div className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">
                  {sec.group}
                </div>
                <div className="space-y-1">
                  {sec.items.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname === item.to;
                    const dueCount =
                      "certCode" in item && item.certCode
                        ? attentionCounts[item.certCode] || 0
                        : 0;
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                          active
                            ? "bg-accent text-accent-fg shadow-sm"
                            : "text-fg hover:bg-surface-2"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>

                        {dueCount > 0 ? (
                          <span
                            className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${
                              active
                                ? "bg-white/25 text-accent-fg"
                                : "bg-warn/15 text-warn"
                            }`}
                          >
                            {dueCount}
                          </span>
                        ) : (
                          "proBadge" in item &&
                          item.proBadge && (
                            <span
                              className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                active
                                  ? "bg-white/20 text-accent-fg"
                                  : "bg-warn/15 text-warn"
                              }`}
                            >
                              PRO
                            </span>
                          )
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {/* Sidebar Footer: Updates, Theme, Logout, and Bottom-Left-Most Absos Attribution */}
          <div className="space-y-2.5 border-t border-border bg-surface p-3">
            {onManualUpdateCheck && (
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={onManualUpdateCheck}
                className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  updateAvailableVersion
                    ? "border-success/40 bg-success/10 text-success hover:bg-success/15"
                    : "border-border bg-surface-2/60 text-fg hover:bg-surface-2"
                }`}
              >
                <span className="flex items-center gap-2">
                  {updateAvailableVersion ? (
                    <Download className="h-3.5 w-3.5" />
                  ) : (
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        checkingUpdate ? "animate-spin text-accent" : "text-muted"
                      }`}
                    />
                  )}
                  <span>
                    {checkingUpdate
                      ? "Checking GitHub..."
                      : updateAvailableVersion
                        ? `Update Available (v${updateAvailableVersion})`
                        : "Check for Updates"}
                  </span>
                </span>
              </button>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Toggle light and dark mode"
                onClick={() =>
                  setTheme(resolvedTheme === "dark" ? "light" : "dark")
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-2/60 px-2.5 py-1.5 text-xs font-semibold text-fg hover:bg-surface-2"
              >
                {resolvedTheme === "dark" ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-warn" />
                    <span>Light Theme</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-accent" />
                    <span>Dark Theme</span>
                  </>
                )}
              </button>

              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-2/60 px-2.5 py-1.5 text-xs font-semibold text-fg hover:border-danger/40 hover:bg-danger/10 hover:text-danger"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              )}
            </div>

            <div className="border-t border-border/80 pt-2.5">
              <AbsosAttribution />
            </div>
          </div>
        </aside>

        {/* Main Content Canvas */}
        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-6xl space-y-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
