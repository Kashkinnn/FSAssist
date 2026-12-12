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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-fg">
            Activity &amp; Audit Logs
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Read-only record of all station logins, record edits, renewals,
            exports, and SMS dispatches
          </p>
        </div>

        <Badge variant="accent">
          <Lock className="h-3.5 w-3.5" />
          <span>Append-Only Audit Trail</span>
        </Badge>
      </div>

      <Card className="p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, business name, or details..."
              className="pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {["ALL", "AUTH", "CLIENT", "EXPORT", "SMS", "SUBSCRIPTION", "SETTINGS"].map(
              (cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setEntityFilter(cat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    entityFilter === cat
                      ? "bg-accent text-accent-fg"
                      : "bg-surface-2 text-fg hover:bg-border/60"
                  }`}
                >
                  {cat === "ALL" ? `All (${logs.length})` : cat}
                </button>
              )
            )}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2/60 text-xs font-semibold uppercase tracking-wider text-muted">
                <th className="px-3.5 py-3">Timestamp</th>
                <th className="px-3.5 py-3">Action</th>
                <th className="px-3.5 py-3">Target</th>
                <th className="px-3.5 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-surface-2/30">
                  <td className="whitespace-nowrap px-3.5 py-3 font-mono text-xs text-muted">
                    {entry.created_at.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="px-3.5 py-3">
                    <Badge
                      variant={
                        entry.action_type.includes("DELETE") ||
                        entry.action_type.includes("FAILED")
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
                  <td className="px-3.5 py-3 font-semibold text-fg">
                    {entry.entity_label}
                  </td>
                  <td className="px-3.5 py-3 text-xs text-muted">
                    {entry.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex items-center gap-2 border-t border-border pt-3 text-xs text-muted">
          <ShieldCheck className="h-4 w-4 text-success" />
          <ScrollText className="h-4 w-4 text-muted" />
          <span>
            Showing {filtered.length} permanent audit record(s). Audit entries
            cannot be altered or deleted.
          </span>
        </div>
      </Card>
    </div>
  );
}
