import React from "react";
import { useNavigate } from "react-router-dom";
import {
  Flame,
  Lock,
  Minus,
  Radio,
  ShieldCheck,
  Square,
  UserCheck,
  X,
} from "lucide-react";
import { SmsConfig, SubscriptionStatus } from "../types";

export function TitleBar({
  subscription,
  smsConfig,
  stationLocation,
  adminName,
}: {
  subscription: SubscriptionStatus | null;
  smsConfig: SmsConfig | null;
  stationLocation: string;
  adminName?: string | null;
}) {
  const navigate = useNavigate();

  const handleMinimize = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().minimize();
    } catch {
      // Browser preview fallback
    }
  };

  const handleMaximize = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().toggleMaximize();
    } catch {
      // Browser preview fallback
    }
  };

  const handleClose = async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch {
      // Browser preview fallback
    }
  };

  return (
    <div
      data-tauri-drag-region
      className="flex h-12 shrink-0 select-none items-center justify-between border-b border-border bg-surface pl-4 pr-0 print:hidden"
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-2 rounded-lg py-1 pr-2 text-left hover:opacity-90"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent text-accent-fg">
            <Flame className="h-3.5 w-3.5" />
          </span>
          <span className="font-brand text-sm font-bold tracking-[0.01em] text-fg">
            FSAssist — {stationLocation}
          </span>
        </button>

        {subscription && (
          <button
            type="button"
            onClick={() => navigate("/subscription")}
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${
              subscription.is_pro_active
                ? "border border-success/30 bg-success/15 text-success"
                : "border border-border bg-surface-2 text-muted hover:text-fg"
            }`}
          >
            {subscription.is_pro_active ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  PRO Active
                  {subscription.days_remaining !== null
                    ? ` • ${subscription.days_remaining}d left`
                    : ""}
                </span>
              </>
            ) : (
              <>
                <Lock className="h-3 w-3 text-warn" />
                <span>Free Tier • Activate Pro</span>
              </>
            )}
          </button>
        )}

        {smsConfig && (
          <button
            type="button"
            onClick={() => navigate("/sms")}
            className="hidden items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-muted hover:text-fg md:inline-flex"
          >
            <Radio className="h-3 w-3 text-accent" />
            <span>SMS: {smsConfig.mode}</span>
          </button>
        )}
      </div>

      <div data-tauri-drag-region className="flex-1" />

      <div className="flex items-center">
        {adminName && (
          <button
            type="button"
            onClick={() => navigate("/settings")}
            className="mr-2 hidden items-center gap-1.5 rounded-lg border border-border bg-surface-2/70 px-2.5 py-1 text-xs font-semibold text-fg hover:bg-surface-2 sm:inline-flex"
          >
            <UserCheck className="h-3.5 w-3.5 text-accent" />
            <span>{adminName}</span>
          </button>
        )}

        <button
          type="button"
          aria-label="Minimize window"
          onClick={handleMinimize}
          className="flex h-12 w-11 items-center justify-center text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Maximize window"
          onClick={handleMaximize}
          className="flex h-12 w-11 items-center justify-center text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Square className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Close window"
          onClick={handleClose}
          className="flex h-12 w-11 items-center justify-center text-muted hover:bg-[#e81123] hover:text-white active:bg-[#c4101e]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
