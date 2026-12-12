import React from "react";
import absosLogo from "../assets/absos-logo.png";
import { APP_VERSION } from "../lib/api";

export function AbsosAttribution({
  className = "",
  showVersion = true,
}: {
  className?: string;
  showVersion?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2.5 text-left ${className}`}
      data-testid="absos-attribution"
    >
      <img
        src={absosLogo}
        alt="Absos Logo"
        className="h-7 w-7 shrink-0 rounded-md border border-border bg-white object-contain shadow-sm"
      />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[11px] font-semibold text-fg">
          © 2026 Absos. All rights reserved.
        </div>
        {showVersion && (
          <div className="truncate text-[11px] text-muted">
            FSAssist v{APP_VERSION} • 100% Local Data
          </div>
        )}
      </div>
    </div>
  );
}
