import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import {
  AlertTriangle,
  Building2,
  FileCheck2,
  FileSpreadsheet,
  Flame,
  KeyRound,
  Menu,
  MessageSquareText,
  Moon,
  Printer,
  ScrollText,
  Settings,
  Sun,
  Warehouse,
  X,
} from "lucide-react";
import { TitleBar } from "./TitleBar";
import { useTheme } from "../theme";
import {
  getSmsConfig,
  getStationLocation,
  getSubscriptionStatus,
  listClients,
  subscribeStateChange,
} from "../lib/api";
import { SmsConfig, SubscriptionStatus } from "../types";

const NAV_SECTIONS = [
  {
    group: "COMMAND WORKSPACE",
    items: [
      {
        to: "/",
        label: "FSIC for Business",
        certCode: "FSIC_BUSINESS",
        icon: Building2,
      },
      {
        to: "/fsic-occupancy",
        label: "FSIC for Occupancy",
        certCode: "FSIC_OCCUPANCY",
        icon: Warehouse,
      },
      {
        to: "/fsec",
        label: "FSEC",
        certCode: "FSEC",
        icon: FileCheck2,
      },
    ],
  },
  {
    group: "TOOLS & DATA",
    items: [
      {
        to: "/sms",
        label: "Auto-Texting & SMS Logs",
        icon: MessageSquareText,
        proBadge: true,
      },
      {
        to: "/excel",
        label: "Excel Import & Export",
        icon: FileSpreadsheet,
      },
      {
        to: "/reports",
        label: "Print Notices & Reports",
        icon: Printer,
        proBadge: true,
      },
      {
        to: "/audit-logs",
        label: "Audit History & Logs",
        icon: ScrollText,
      },
    ],
  },
  {
    group: "GENERAL",
    items: [
      {
        to: "/subscription",
        label: "Subscription & License",
        icon: KeyRound,
      },
      {
        to: "/settings",
        label: "Station Settings",
        icon: Settings,
      },
    ],
  },
];

const PAGE_TITLES: Record<string, string> = {
  "/": "FSIC for Business",
  "/fsic-occupancy": "FSIC for Occupancy",
  "/fsec": "FSEC (Fire Safety Evaluation Clearance)",
  "/sms": "Auto-Texting & SMS Logs",
  "/excel": "Excel Import & Export",
  "/reports": "Print Notices & Reports",
  "/audit-logs": "Audit History & Logs",
  "/subscription": "Subscription & License",
  "/settings": "Station Settings",
};

export function Layout({
  actions,
  children,
}: {
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );
  const [smsConfig, setSmsConfig] = useState<SmsConfig | null>(null);
  const [stationLocation, setStationLocation] = useState("Local Fire Station");
  const [attentionCounts, setAttentionCounts] = useState<Record<string, number>>(
    {}
  );
  const location = useLocation();
  const { resolvedTheme, setTheme } = useTheme();

  const refreshChromeState = async () => {
    const [sub, sms, loc, allClients] = await Promise.all([
      getSubscriptionStatus(),
      getSmsConfig(),
      getStationLocation(),
      listClients({}),
    ]);
    setSubscription(sub);
    setSmsConfig(sms);
    setStationLocation(loc);
    const counts: Record<string, number> = {
      FSIC_BUSINESS: 0,
      FSIC_OCCUPANCY: 0,
      FSEC: 0,
    };
    for (const c of allClients) {
      if (
        c.expiry_bucket === "ExpiringSoon30d" ||
        c.expiry_bucket === "Overdue"
      ) {
        const key = (c.certificate_type || "FSIC_BUSINESS").toUpperCase();
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    setAttentionCounts(counts);
  };

  useEffect(() => {
    refreshChromeState();
    return subscribeStateChange(() => {
      refreshChromeState();
    });
  }, []);

  const pageTitle = PAGE_TITLES[location.pathname] || "FSIC for Business";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bg text-fg">
      <TitleBar
        subscription={subscription}
        smsConfig={smsConfig}
        stationLocation={stationLocation}
      />

      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-surface px-4 print:hidden">
        <div className="flex items-center gap-3">
          <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <Dialog.Trigger asChild>
              <button
                type="button"
                aria-label="Open navigation menu"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface-2 text-fg hover:bg-border/60"
              >
                <Menu className="h-[18px] w-[18px]" />
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
              <Dialog.Content asChild>
                <motion.aside
                  initial={{ x: -300 }}
                  animate={{ x: 0 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="fixed bottom-0 left-0 top-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface p-4 shadow-xl"
                >
                  <div className="flex items-center justify-between border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg">
                        <Flame className="h-4 w-4" />
                      </span>
                      <div>
                        <Dialog.Title className="font-display text-xs font-bold uppercase tracking-wider text-muted">
                          MAIN MENU
                        </Dialog.Title>
                        <Dialog.Description className="sr-only">
                          FSAssist Navigation Drawer
                        </Dialog.Description>
                      </div>
                    </div>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Close navigation menu"
                        className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-fg"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </Dialog.Close>
                  </div>

                  <nav className="mt-4 flex-1 space-y-5 overflow-y-auto">
                    {NAV_SECTIONS.map((sec) => (
                      <div key={sec.group}>
                        <div className="mb-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-muted">
                          {sec.group}
                        </div>
                        <div className="space-y-1">
                          {sec.items.map((item) => {
                            const Icon = item.icon;
                            const active = location.pathname === item.to;
                            return (
                              <Link
                                key={item.to}
                                to={item.to}
                                onClick={() => setDrawerOpen(false)}
                                className={`flex items-center justify-between rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                                  active
                                    ? "bg-accent text-accent-fg"
                                    : "text-fg hover:bg-surface-2"
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <Icon className="h-[18px] w-[18px]" />
                                  <span>
                                    {item.label}
                                    {"certCode" in item &&
                                    item.certCode &&
                                    (attentionCounts[item.certCode] || 0) > 0
                                      ? ` (${attentionCounts[item.certCode]})`
                                      : ""}
                                  </span>
                                </span>
                                {"proBadge" in item && item.proBadge && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                      active
                                        ? "bg-white/20 text-white"
                                        : "bg-warn/15 text-warn"
                                    }`}
                                  >
                                    PRO
                                  </span>
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </nav>
                </motion.aside>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          <div className="flex items-center gap-1.5 text-sm">
            <Link
              to="/"
              className="font-brand text-muted transition-colors hover:text-fg"
            >
              FSAssist
            </Link>
            <span className="text-muted">/</span>
            <span className="font-display text-sm font-semibold text-fg">
              {pageTitle}
            </span>
          </div>
        </div>

        {actions && (
          <div className="ml-auto flex items-center gap-2">{actions}</div>
        )}
      </header>

      {subscription?.is_pro_active &&
        subscription.days_remaining !== null &&
        subscription.days_remaining <= 7 && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-warn/30 bg-warn/15 px-4 py-2 text-xs text-fg print:hidden"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
              <span>
                <strong>1-Week Subscription Reminder:</strong> Only{" "}
                <strong>{subscription.days_remaining} day(s)</strong> left
                before your FSAssist Pro access expires on{" "}
                <strong>{subscription.expires_at}</strong>.
              </span>
            </div>
            <Link
              to="/subscription"
              className="shrink-0 rounded-md bg-warn px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-95"
            >
              Renew Subscription
            </Link>
          </div>
        )}

      <main className="flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-6xl space-y-5">{children}</div>
      </main>

      <button
        type="button"
        aria-label="Toggle light and dark mode"
        title={
          resolvedTheme === "dark"
            ? "Switch to Light Mode"
            : "Switch to Dark Mode"
        }
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        className="fixed bottom-4 right-4 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-fg shadow-md transition-colors hover:bg-surface-2 print:hidden"
      >
        {resolvedTheme === "dark" ? (
          <Sun className="h-4 w-4 text-warn" />
        ) : (
          <Moon className="h-4 w-4 text-accent" />
        )}
      </button>
    </div>
  );
}
