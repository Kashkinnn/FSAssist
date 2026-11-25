import React from "react";
import { useNavigate } from "react-router-dom";
import { Flame, Lock, Minus, Radio, ShieldCheck, Square, X } from "lucide-react";
import { SmsConfig, SubscriptionStatus } from "../types";

export function TitleBar({
  subscription,
  smsConfig,
}: {
  subscription: SubscriptionStatus | null;
  smsConfig: SmsConfig | null;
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
      className="flex h-[56px] select-none items-center justify-between border-b border-border bg-surface pl-6 pr-0 print:hidden"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="flex items-center gap-2 rounded-lg py-1 pr-2 text-left hover:opacity-90"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-accent text-accent-fg">
            <Flame className="h-3.5 w-3.5" />
          </span>
          <span className="font-brand text-[15px] font-semibold tracking-[0.01em] text-fg">
            FSAssist
          </span>
        </button>

        {subscription && (
          <button
            type="button"
            onClick={() => navigate("/subscription")}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
              subscription.is_pro_active
                ? "bg-success/15 text-success border border-success/30"
                : "bg-surface-2 text-muted border border-border hover:text-fg"
            }`}
          >
            {subscription.is_pro_active ? (
              <>
                <ShieldCheck className="h-3 w-3" />
                <span>
                  PRO ACTIVE
                  {subscription.days_remaining !== null
                    ? ` • ${subscription.days_remaining}d left`
                    : ""}
                </span>
              </>
            ) : (
              <>
                <Lock className="h-3 w-3 text-warn" />
                <span>FREE TIER • Activate Pro</span>
              </>
            )}
          </button>
        )}

        {smsConfig && (
          <button
            type="button"
            onClick={() => navigate("/sms")}
            className="hidden sm:inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-muted hover:text-fg"
          >
            <Radio className="h-3 w-3 text-accent" />
            <span>SMS: {smsConfig.mode}</span>
          </button>
        )}
      </div>

      <div
        data-tauri-drag-region
        className="flex-1 text-center text-xs text-muted hidden md:block"
      >
        {subscription?.station_name || "BFP Local Fire Station"} — Inspection &amp;
        Renewal Utility
      </div>

      <div className="flex items-center">
        <button
          type="button"
          aria-label="Minimize window"
          onClick={handleMinimize}
          className="flex h-[56px] w-[46px] items-center justify-center text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Maximize window"
          onClick={handleMaximize}
          className="flex h-[56px] w-[46px] items-center justify-center text-muted hover:bg-surface-2 hover:text-fg"
        >
          <Square className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Close window"
          onClick={handleClose}
          className="flex h-[56px] w-[46px] items-center justify-center text-muted hover:bg-[#e81123] hover:text-white active:bg-[#c4101e]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
