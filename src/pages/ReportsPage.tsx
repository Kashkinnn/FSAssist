import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Printer } from "lucide-react";
import { Badge, Button, Card, useToast } from "../components/ui";
import {
  getSubscriptionStatus,
  listClients,
  subscribeStateChange,
} from "../lib/api";
import { ClientRecord, SubscriptionStatus } from "../types";

export function ReportsPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [expiringClients, setExpiringClients] = useState<ClientRecord[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(
    null
  );

  useEffect(() => {
    const load = async () => {
      const [exp, sub] = await Promise.all([
        listClients({ bucket: "EXPIRING_30D" }),
        getSubscriptionStatus(),
      ]);
      setExpiringClients(exp);
      setSubscription(sub);
    };
    load();
    return subscribeStateChange(load);
  }, []);

  const handlePrint = () => {
    if (!subscription?.is_pro_active) {
      pushToast(
        "error",
        "Pro subscription required to print official 30-day renewal rosters."
      );
      navigate("/subscription");
      return;
    }
    window.print();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display text-xl font-bold text-fg">
            Printable Renewal Notices &amp; Summary
          </h1>
          <p className="mt-0.5 text-sm text-muted">
            Print-ready 30-day renewal roster (sidebar and window bar hide
            automatically when printing)
          </p>
        </div>

        <Button variant="primary" onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          <span>Print Renewal Roster</span>
          {!subscription?.is_pro_active && <Lock className="h-3.5 w-3.5" />}
        </Button>
      </div>

      <Card className="p-6">
        <div className="border-b border-border pb-4 text-center">
          <div className="text-xs font-bold uppercase tracking-widest text-muted">
            Republic of the Philippines • Bureau of Fire Protection
          </div>
          <h2 className="mt-1 font-display text-xl font-bold text-fg">
            {subscription?.station_name || "BFP Local Fire Station"}
          </h2>
          <p className="text-sm text-muted">
            30-Day Fire Safety Inspection Certificate Renewal Roster
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2/60 text-xs font-semibold uppercase tracking-wider text-muted">
                <th className="px-3 py-2.5">No. / ID #</th>
                <th className="px-3 py-2.5">Business Name</th>
                <th className="px-3 py-2.5">Owner / Representative</th>
                <th className="px-3 py-2.5">Mobile</th>
                <th className="px-3 py-2.5">Certificate #</th>
                <th className="px-3 py-2.5">Expires</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">SMS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {expiringClients.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2.5 font-semibold">
                    {c.record_number} ({c.id_number})
                  </td>
                  <td className="px-3 py-2.5 font-semibold">
                    {c.business_name}
                  </td>
                  <td className="px-3 py-2.5">{c.owner_name}</td>
                  <td className="px-3 py-2.5">{c.mobile_number || "—"}</td>
                  <td className="px-3 py-2.5">{c.fsic_number || "—"}</td>
                  <td className="px-3 py-2.5">{c.expiration_date || "—"}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="warn">{c.countdown_badge}</Badge>
                  </td>
                  <td className="px-3 py-2.5 text-xs">{c.reminder_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
