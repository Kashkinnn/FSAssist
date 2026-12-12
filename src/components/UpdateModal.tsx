import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { Badge, Button, Modal, useToast } from "./ui";
import { downloadAndInstallUpdate, isTauriRuntime } from "../lib/api";
import { UpdateCheckResult, UpdateProgressPayload } from "../types";

export function UpdateModal({
  open,
  onClose,
  updateInfo,
}: {
  open: boolean;
  onClose: () => void;
  updateInfo: UpdateCheckResult | null;
}) {
  const { pushToast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<UpdateProgressPayload | null>(null);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<UpdateProgressPayload>("fsassist://update-progress", (evt) => {
          setProgress(evt.payload);
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // ignore outside Tauri
      });
    return () => {
      if (unlisten) unlisten();
    };
  }, [open]);

  if (!updateInfo) return null;

  const formatBytes = (bytes: number | null) => {
    if (!bytes || bytes <= 0) return "";
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleInstall = async () => {
    setDownloading(true);
    setProgress(null);
    try {
      await downloadAndInstallUpdate(updateInfo);
      pushToast(
        "success",
        `Launching FSAssist v${updateInfo.latest_version} installer...`
      );
      onClose();
    } catch (err) {
      pushToast("error", (err as Error).message);
      setDownloading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!downloading) onClose();
      }}
      windowTitle="GitHub Software Update"
      title={`New Update Available — v${updateInfo.latest_version}`}
      description={`Installed version: v${updateInfo.current_version} • Latest GitHub release: v${updateInfo.latest_version}`}
      maxWidthClass="w-[min(540px,95vw)]"
    >
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success/10 p-3">
          <div className="flex items-center gap-2 font-semibold text-fg">
            <CheckCircle2 className="h-4 w-4 text-success" />
            <span>{updateInfo.release_title}</span>
          </div>
          <Badge variant="success">
            {updateInfo.asset_size
              ? `Installer • ${formatBytes(updateInfo.asset_size)}`
              : "GitHub Release"}
          </Badge>
        </div>

        <div className="rounded-xl border border-border bg-surface-2/50 p-3.5">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-muted">
            Release Notes
          </div>
          <div className="max-h-48 overflow-y-auto whitespace-pre-line text-sm text-fg">
            {updateInfo.release_notes?.trim() ||
              "Performance, security, and user interface improvements."}
          </div>
        </div>

        {downloading && (
          <div className="space-y-1.5 rounded-xl border border-border bg-surface p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-fg">
              <span className="flex items-center gap-1.5">
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-accent" />
                <span>Downloading installer from GitHub...</span>
              </span>
              <span>
                {progress?.percent !== null && progress?.percent !== undefined
                  ? `${progress.percent}%`
                  : ""}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${progress?.percent ?? 25}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <a
            href={updateInfo.html_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-fg"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>View Release on GitHub</span>
          </a>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={downloading}
              onClick={onClose}
            >
              Remind Me Later
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={downloading || !updateInfo.asset_url}
              onClick={handleInstall}
            >
              <Download className="h-4 w-4" />
              <span>
                {downloading
                  ? "Installing..."
                  : "Download & Install Update"}
              </span>
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
