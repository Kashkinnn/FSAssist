import React, { useEffect, useState } from "react";
import {
  Building2,
  Calendar,
  ClipboardCheck,
  Edit3,
  FileText,
  History,
  Lock,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  Send,
  Shield,
  StickyNote,
  User,
  Users,
} from "lucide-react";
import { Badge, Button, Modal, Textarea, useToast } from "./ui";
import { ClientRecord, RenewalHistoryEntry } from "../types";
import { getRenewalHistory, updateClient } from "../lib/api";

const CERTIFICATE_LABELS: Record<string, string> = {
  FSIC_BUSINESS: "FSIC for Business",
  FSIC_OCCUPANCY: "FSIC for Occupancy",
  FSEC: "FSEC",
};

export function ClientProfileModal({
  open,
  onClose,
  client,
  isProActive,
  onEdit,
  onRenew,
  onSendSms,
  onRequirePro,
  onClientUpdated,
}: {
  open: boolean;
  onClose: () => void;
  client: ClientRecord | null;
  isProActive: boolean;
  onEdit: (client: ClientRecord) => void;
  onRenew: (client: ClientRecord) => void;
  onSendSms: (client: ClientRecord) => void;
  onRequirePro: () => void;
  onClientUpdated: () => Promise<void>;
}) {
  const { pushToast } = useToast();
  const [history, setHistory] = useState<RenewalHistoryEntry[]>([]);
  const [staffNote, setStaffNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    if (open && client) {
      setStaffNote(client.notes || "");
      getRenewalHistory(client.id).then(setHistory);
    }
  }, [open, client]);

  if (!client) return null;

  const certLabel =
    CERTIFICATE_LABELS[client.certificate_type || "FSIC_BUSINESS"] ||
    "FSIC for Business";

  const handleSaveStaffNote = async () => {
    if (!isProActive) {
      onRequirePro();
      return;
    }
    setSavingNote(true);
    try {
      await updateClient(client.id, {
        record_number: client.record_number,
        id_number: client.id_number,
        business_name: client.business_name,
        owner_name: client.owner_name,
        mobile_number: client.mobile_number,
        address: client.address || "",
        occupancy_type: client.occupancy_type || "Business",
        certificate_type: client.certificate_type || "FSIC_BUSINESS",
        io_date_issued: client.io_date_issued,
        notice_of_fsi: client.notice_of_fsi,
        inspection_team: client.inspection_team,
        fsic_number: client.fsic_number,
        fsic_date_issued: client.fsic_date_issued,
        expiration_date: client.expiration_date,
        notes: staffNote,
      });
      pushToast("success", "Saved staff note to client profile.");
      await onClientUpdated();
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Client & Business Profile — ${client.business_name}`}
      description={`Record ${client.record_number} • ID ${client.id_number} • ${certLabel}`}
      maxWidthClass="w-[min(760px,95vw)]"
    >
      <div className="space-y-4 text-xs">
        {/* Top Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-2/60 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{certLabel}</Badge>
            <Badge variant="neutral">
              Occupancy: {client.occupancy_type || "Business"}
            </Badge>
            <Badge
              variant={
                client.expiry_bucket === "Overdue"
                  ? "danger"
                  : client.expiry_bucket === "ExpiringSoon30d"
                    ? "warn"
                    : "success"
              }
            >
              {client.countdown_badge}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onSendSms(client)}
            >
              <Send className="h-3.5 w-3.5 text-accent" />
              <span>Send SMS</span>
              {!isProActive && <Lock className="h-3 w-3" />}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onEdit(client)}
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Profile</span>
              {!isProActive && <Lock className="h-3 w-3" />}
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => onRenew(client)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Renew Certificate</span>
              {!isProActive && <Lock className="h-3 w-3" />}
            </Button>
          </div>
        </div>

        {/* Two-Column Full Details Grid */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Establishment & Contact Info */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
            <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted">
              <Building2 className="h-3.5 w-3.5 text-accent" />
              <span>Establishment &amp; Contact Details</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-muted">Business Name</div>
                <div className="font-semibold text-fg">
                  {client.business_name}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">Type of Occupancy</div>
                <div className="font-semibold text-fg">
                  {client.occupancy_type || "Business"}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <User className="h-3 w-3" />
                  <span>Owner / Representative</span>
                </div>
                <div className="font-semibold text-fg">{client.owner_name}</div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <Phone className="h-3 w-3" />
                  <span>Phone Number</span>
                </div>
                <div className="font-mono font-semibold text-fg">
                  {client.mobile_number || "Not provided"}
                </div>
              </div>
              <div className="col-span-2">
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <MapPin className="h-3 w-3" />
                  <span>Business Address</span>
                </div>
                <div className="font-medium text-fg">
                  {client.address || "No street address recorded"}
                </div>
              </div>
            </div>
          </div>

          {/* BFP Inspection & FSIC Details */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
            <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted">
              <Shield className="h-3.5 w-3.5 text-accent" />
              <span>BFP Inspection &amp; Certificate Details</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="text-[11px] text-muted">
                  Number / ID Number
                </div>
                <div className="font-semibold text-fg">
                  {client.record_number} • {client.id_number}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <FileText className="h-3 w-3" />
                  <span>FSIC / FSEC Number</span>
                </div>
                <div className="font-semibold text-fg">
                  {client.fsic_number || "Pending"}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <Calendar className="h-3 w-3" />
                  <span>IO Date Issued</span>
                </div>
                <div className="font-medium text-fg">
                  {client.io_date_issued || "—"}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <ClipboardCheck className="h-3 w-3" />
                  <span>Notice of FSI</span>
                </div>
                <div className="font-medium text-fg">
                  {client.notice_of_fsi || "—"}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1 text-[11px] text-muted">
                  <Users className="h-3 w-3" />
                  <span>Inspection Team</span>
                </div>
                <div className="font-medium text-fg">
                  {client.inspection_team || "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted">
                  Issued / Expiration Date
                </div>
                <div className="font-medium text-fg">
                  {client.fsic_date_issued || "—"} →{" "}
                  <span className="font-semibold">
                    {client.expiration_date || "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Staff Note Section */}
        <div className="space-y-2 rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="profile-staff-note"
              className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted"
            >
              <StickyNote className="h-3.5 w-3.5 text-accent" />
              <span>Staff Note</span>
            </label>
            <Button
              size="sm"
              variant="secondary"
              disabled={savingNote}
              onClick={handleSaveStaffNote}
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Staff Note</span>
              {!isProActive && <Lock className="h-3 w-3" />}
            </Button>
          </div>
          <Textarea
            id="profile-staff-note"
            rows={2}
            value={staffNote}
            onChange={(e) => setStaffNote(e.target.value)}
            placeholder="Add station staff remarks, inspection observations, or follow-up notes..."
          />
        </div>

        {/* Renewal & Inspection History Timeline */}
        <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3.5">
          <div className="flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider text-muted">
            <History className="h-3.5 w-3.5 text-accent" />
            <span>Renewal &amp; Inspection History ({history.length})</span>
          </div>

          {history.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted">
              No archived prior renewal cycles yet. When this certificate is
              renewed for next year, the current cycle ({client.fsic_number || "Active"}) will be archived here automatically.
            </p>
          ) : (
            <div className="space-y-2">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="rounded-lg border border-border bg-surface-2/50 p-2.5"
                >
                  <div className="flex items-center justify-between font-semibold text-fg">
                    <span>Certificate #: {h.fsic_number || "N/A"}</span>
                    <span className="text-muted">
                      Issued: {h.fsic_date_issued || "—"} • Expired:{" "}
                      {h.expiration_date || "—"}
                    </span>
                  </div>
                  <div className="mt-1 text-muted">
                    IO Date: {h.io_date_issued || "—"} • Notice:{" "}
                    {h.notice_of_fsi || "—"} • Inspection Team:{" "}
                    {h.inspection_team || "—"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
