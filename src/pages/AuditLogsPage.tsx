import React, { useEffect, useState } from "react";
import { Lock, ScrollText, Search, ShieldCheck } from "lucide-react";
import { Badge, Card, Input } from "../components/ui";
import { listAuditLogs, subscribeStateChange } from "../lib/api";
import { AuditLogEntry } from "../types";

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [entityFilter, setEntityFilter] = useState("ALL");

  const loadLogs = async () => {
    const items = await listAuditLogs();
    setLogs(items);
  };

  useEffect(() => {
    loadLogs();
    return subscribeStateChange(loadLogs);
  }, []);

  const needle = search.trim().toLowerCase();
  const filtered = logs.filter((entry) => {
    if (entityFilter !== "ALL" && entry.entity_type !== entityFilter) {
      return false;
    }
    if (!needle) return true;
    return (
      entry.action_type.toLowerCase().includes(needle) ||
      entry.entity_label.toLowerCase().includes(needle) ||
      entry.details.toLowerCase().includes(needle)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold text-fg">
            Audit History &amp; Change Logs
          </h1>
          <p className="text-xs text-muted">
            Append-only local station activity log tracking all client edits,
            renewals, SMS dispatches, and system changes
          </p>
        </div>

        <Badge variant="accent">
          <Lock className="h-3 w-3" />
          <span>Immutable Log — Cannot Be Edited or Deleted</span>
        </Badge>
      </div>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, business name, or change details..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["ALL", "CLIENT", "SMS", "SUBSCRIPTION", "SETTINGS"].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setEntityFilter(cat)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  entityFilter === cat
                    ? "bg-accent text-accent-fg"
                    : "bg-surface-2 text-fg hover:bg-border/60"
                }`}
              >
                {cat === "ALL" ? `All (${logs.length})` : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-2/60 text-muted">
                <th className="p-2.5 font-semibold">Timestamp</th>
                <th className="p-2.5 font-semibold">Action</th>
                <th className="p-2.5 font-semibold">Target / Entity</th>
                <th className="p-2.5 font-semibold">Change Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-surface-2/30">
                  <td className="p-2.5 whitespace-nowrap font-mono text-[11px] text-muted">
                    {entry.created_at.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="p-2.5">
                    <Badge
                      variant={
                        entry.action_type.includes("DELETE")
                          ? "danger"
                          : entry.action_type.includes("SMS") ||
                              entry.action_type.includes("TRIAL")
                            ? "warn"
                            : "neutral"
                      }
                    >
                      {entry.action_type}
                    </Badge>
                  </td>
                  <td className="p-2.5 font-semibold text-fg">
                    {entry.entity_label}
                  </td>
                  <td className="p-2.5 text-muted">{entry.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-3 text-[11px] text-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-success" />
          <ScrollText className="h-3.5 w-3.5 text-muted" />
          <span>
            Showing {filtered.length} permanent audit record(s). Edit and delete
            operations are permanently disabled for audit integrity.
          </span>
        </div>
      </Card>
    </div>
  );
}
