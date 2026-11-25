import React, { useEffect, useState } from "react";
import { Badge, Modal } from "./ui";
import { ClientRecord, RenewalHistoryEntry } from "../types";
import { getRenewalHistory } from "../lib/api";

export function HistoryModal({
  open,
  onClose,
  client,
}: {
  open: boolean;
  onClose: () => void;
  client: ClientRecord | null;
}) {
  const [entries, setEntries] = useState<RenewalHistoryEntry[]>([]);

  useEffect(() => {
    if (open && client) {
      getRenewalHistory(client.id).then(setEntries);
    }
  }, [open, client]);

  if (!client) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      windowTitle="Inspection & Renewal History"
      title={client.business_name}
      description={`Owner: ${client.owner_name} • ID: ${client.id_number}`}
      maxWidthClass="w-[min(640px,95vw)]"
    >
      <div className="space-y-3">
        <div className="rounded-lg border border-accent/30 bg-accent/5 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-fg">
              Current Active Cycle: {client.fsic_number || "Pending FSIC"}
            </span>
            <Badge variant="accent">{client.countdown_badge}</Badge>
          </div>
          <div className="mt-1 text-muted">
            IO Issued: {client.io_date_issued || "—"} • Notice:{" "}
            {client.notice_of_fsi || "—"} • Team:{" "}
            {client.inspection_team || "—"} • FSIC Issued:{" "}
            {client.fsic_date_issued || "—"} • Expires:{" "}
            {client.expiration_date || "—"}
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            No archived prior-year cycles yet for this business.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-muted">
              Archived Prior Cycles ({entries.length})
            </div>
            {entries.map((h) => (
              <div
                key={h.id}
                className="rounded-lg border border-border bg-surface-2/60 p-3 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-fg">
                  <span>FSIC #: {h.fsic_number || "N/A"}</span>
                  <span className="text-muted">
                    Expired: {h.expiration_date || "—"}
                  </span>
                </div>
                <div className="mt-1 text-muted">
                  IO Date: {h.io_date_issued || "—"} • Notice:{" "}
                  {h.notice_of_fsi || "—"} • Team: {h.inspection_team || "—"} •
                  FSIC Issued: {h.fsic_date_issued || "—"}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
