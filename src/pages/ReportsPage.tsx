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
        "Pro subscription required to print official 1-Month Renewal Notices."
      );
      navigate("/subscription");
      return;
    }
    window.print();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-lg font-bold text-fg">
            Printable 1-Month Renewal Notices &amp; FSI Summary
          </h1>
          <p className="text-xs text-muted">
            Print-ready BFP station roster (TitleBar and Header automatically
            hide during printing)
          </p>
        </div>

        <Button variant="primary" onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          <span>Print 1-Month Renewal Roster</span>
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
          <p className="text-xs text-muted">
            Mandatory 1-Month (30-Day) FSIC Renewal Reminder Roster
          </p>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-surface-2/60 text-muted">
                <th className="p-2">No. / ID #</th>
                <th className="p-2">Business Name</th>
                <th className="p-2">Owner / Representative</th>
                <th className="p-2">Mobile</th>
                <th className="p-2">FSIC #</th>
                <th className="p-2">Expiration Date</th>
                <th className="p-2">Countdown</th>
                <th className="p-2">SMS Reminder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {expiringClients.map((c) => (
                <tr key={c.id}>
                  <td className="p-2 font-semibold">
                    {c.record_number} ({c.id_number})
                  </td>
                  <td className="p-2 font-semibold">{c.business_name}</td>
                  <td className="p-2">{c.owner_name}</td>
                  <td className="p-2">{c.mobile_number || "—"}</td>
                  <td className="p-2">{c.fsic_number || "—"}</td>
                  <td className="p-2">{c.expiration_date || "—"}</td>
                  <td className="p-2">
                    <Badge variant="warn">{c.countdown_badge}</Badge>
                  </td>
                  <td className="p-2">{c.reminder_status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
