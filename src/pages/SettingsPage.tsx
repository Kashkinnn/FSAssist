import React, { useEffect, useState } from "react";
import {
  Copy,
  Database,
  Download,
  FileText,
  KeyRound,
  Mail,
  MapPin,
  RefreshCw,
  Save,
  Send,
  Shield,
  UserCheck,
} from "lucide-react";
import { Badge, Button, Card, Input, Modal, useToast } from "../components/ui";
import { AbsosAttribution } from "../components/AbsosAttribution";
import {
  APP_VERSION,
  changeAdminPassword,
  getAuthStatus,
  getSmtpConfig,
  getStationExportMeta,
  getStationLocation,
  regenerateRecoveryKey,
  saveRecoveryKeyFile,
  saveSmtpConfig,
  saveStationExportMeta,
  saveStationLocation,
  seedDemoClients,
  sendTestSmtpEmail,
  updateAdminProfile,
} from "../lib/api";
import { UpdateCheckResult } from "../types";

export function SettingsPage({
  onManualUpdateCheck,
  checkingUpdate = false,
  updateInfo = null,
}: {
  onManualUpdateCheck?: () => void;
  checkingUpdate?: boolean;
  updateInfo?: UpdateCheckResult | null;
}) {
  const { pushToast } = useToast();
  const [stationLocation, setStationLocation] = useState("");
  const [stationProvince, setStationProvince] = useState("");
  const [stationMunicipality, setStationMunicipality] = useState("");

  // Admin Profile state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");

  // Recovery Key Regeneration state
  const [regenPassword, setRegenPassword] = useState("");
  const [freshRecoveryKey, setFreshRecoveryKey] = useState<string | null>(null);

  // Local SMTP state
  const [smtpHost, setSmtpHost] = useState("smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUsername, setSmtpUsername] = useState("");
  const [smtpAppPassword, setSmtpAppPassword] = useState("");
  const [smtpFromName, setSmtpFromName] = useState("FSAssist Local Security");
  const [smtpHasPassword, setSmtpHasPassword] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  // Terms modal
  const [termsOpen, setTermsOpen] = useState(false);

  useEffect(() => {
    getStationLocation().then(setStationLocation);
    getStationExportMeta().then((m) => {
      setStationProvince(m.province);
      setStationMunicipality(m.municipality);
    });
    getAuthStatus().then((st) => {
      if (st.admin) {
        setDisplayName(st.admin.display_name);
        setUsername(st.admin.username);
        setEmail(st.admin.email);
        setMobileNumber(st.admin.mobile_number);
      }
    });
    getSmtpConfig().then((cfg) => {
      setSmtpHost(cfg.host);
      setSmtpPort(cfg.port);
      setSmtpUsername(cfg.username);
      setSmtpFromName(cfg.from_name);
      setSmtpHasPassword(cfg.has_password);
    });
  }, []);

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const saved = await saveStationLocation(stationLocation);
    setStationLocation(saved);
    const savedMeta = await saveStationExportMeta({
      province: stationProvince,
      municipality: stationMunicipality || saved,
    });
    setStationProvince(savedMeta.province);
    setStationMunicipality(savedMeta.municipality);
    pushToast("success", `Updated station identity and Annex export location.`);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateAdminProfile({
        display_name: displayName,
        username,
        email,
        mobile_number: mobileNumber,
      });
      pushToast("success", "Updated Station Admin profile.");
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      pushToast("error", "New passwords do not match.");
      return;
    }
    try {
      await changeAdminPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      pushToast("success", "Station Admin password changed.");
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleRegenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const key = await regenerateRecoveryKey(regenPassword);
      setRegenPassword("");
      setFreshRecoveryKey(key);
      pushToast("success", "Generated a new Emergency Recovery Key.");
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await saveSmtpConfig({
        host: smtpHost,
        port: smtpPort,
        username: smtpUsername,
        app_password: smtpAppPassword,
        from_name: smtpFromName,
      });
      setSmtpHasPassword(updated.has_password);
      setSmtpAppPassword("");
      pushToast("success", "Saved local SMTP email configuration.");
    } catch (err) {
      pushToast("error", (err as Error).message);
    }
  };

  const handleSendTestEmail = async () => {
    setTestingEmail(true);
    try {
      const msg = await sendTestSmtpEmail();
      pushToast("success", msg);
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-fg">
          Settings, Station Admin Account &amp; Updates
        </h1>
        <p className="mt-0.5 text-sm text-muted">
          Manage your station name, administrator credentials, local SMTP email
          recovery, and GitHub software updates
        </p>
      </div>

      {/* Station Identity & Software Updates */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-3.5 p-5">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-accent" />
            <h2 className="font-display text-base font-bold text-fg">
              Station Identity
            </h2>
          </div>
          <p className="text-sm text-muted">
            Displayed in the top bar as{" "}
            <strong className="text-fg">
              FSAssist — {stationLocation || "Local Fire Station"}
            </strong>
            .
          </p>
          <form onSubmit={handleSaveLocation} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                Station Name (Top Bar)
              </label>
              <Input
                aria-label="Station Location"
                value={stationLocation}
                onChange={(e) => setStationLocation(e.target.value)}
                placeholder="e.g. Asturias Fire Station"
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  Province (Excel Annex A &amp; B)
                </label>
                <Input
                  aria-label="Station Province"
                  value={stationProvince}
                  onChange={(e) => setStationProvince(e.target.value)}
                  placeholder="e.g. CEBU"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  City / Municipality (Excel Annex A &amp; B)
                </label>
                <Input
                  aria-label="Station City or Municipality"
                  value={stationMunicipality}
                  onChange={(e) => setStationMunicipality(e.target.value)}
                  placeholder="e.g. Asturias"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit">
                <Save className="h-4 w-4" />
                <span>Save Station Identity</span>
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-3.5 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Download className="h-4 w-4 text-accent" />
              <h2 className="font-display text-base font-bold text-fg">
                Software Updates (GitHub)
              </h2>
            </div>
            <Badge
              variant={updateInfo?.update_available ? "warn" : "success"}
            >
              v{APP_VERSION} Installed
            </Badge>
          </div>
          <p className="text-sm text-muted">
            FSAssist checks GitHub Releases automatically whenever the app opens
            and whenever you click the button below.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {onManualUpdateCheck && (
              <Button
                type="button"
                variant="secondary"
                disabled={checkingUpdate}
                onClick={onManualUpdateCheck}
              >
                <RefreshCw
                  className={`h-4 w-4 ${checkingUpdate ? "animate-spin" : ""}`}
                />
                <span>
                  {checkingUpdate
                    ? "Checking GitHub..."
                    : "Check for Updates Now"}
                </span>
              </Button>
            )}
          </div>
        </Card>
      </div>

      {/* Admin Profile & Password Security */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-accent" />
            <h2 className="font-display text-base font-bold text-fg">
              Station Admin Profile
            </h2>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-3 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  Admin Name / Rank
                </label>
                <Input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  Username
                </label>
                <Input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  Recovery Email
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-fg">
                  Admin Mobile (SMS Reset)
                </label>
                <Input
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="09175550100"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm">
                <Save className="h-3.5 w-3.5" />
                <span>Update Profile</span>
              </Button>
            </div>
          </form>

          <form
            onSubmit={handleRegenerateKey}
            className="space-y-2.5 border-t border-border pt-4 text-sm"
          >
            <div className="text-xs font-bold uppercase tracking-wider text-muted">
              Emergency Recovery Key
            </div>
            <p className="text-xs text-muted">
              Enter your current password to rotate and download a fresh offline
              Emergency Recovery Key.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="password"
                required
                value={regenPassword}
                onChange={(e) => setRegenPassword(e.target.value)}
                placeholder="Current password"
                className="flex-1"
              />
              <Button type="submit" size="sm" variant="secondary">
                <KeyRound className="h-3.5 w-3.5" />
                <span>Generate New Key</span>
              </Button>
            </div>
          </form>
        </Card>

        <Card className="space-y-4 p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-accent" />
            <h2 className="font-display text-base font-bold text-fg">
              Change Admin Password
            </h2>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                Current Password
              </label>
              <Input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                New Password (8+ characters)
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                Confirm New Password
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
            </div>
            <div className="flex justify-end pt-1">
              <Button type="submit">
                <KeyRound className="h-4 w-4" />
                <span>Update Password</span>
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {/* Local Email (SMTP) Setup for 6-Digit Password Reset Codes */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-accent" />
            <h2 className="font-display text-base font-bold text-fg">
              Local Email (SMTP) for Password Reset Codes
            </h2>
          </div>
          <Badge variant={smtpHasPassword ? "success" : "neutral"}>
            {smtpHasPassword ? "SMTP Configured" : "Optional"}
          </Badge>
        </div>
        <p className="text-sm text-muted">
          Configure a Gmail App Password or station SMTP account so FSAssist can
          email 6-digit password reset codes directly from this computer without
          any external cloud server.
        </p>

        <form onSubmit={handleSaveSmtp} className="space-y-3.5 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                SMTP Host
              </label>
              <Input
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                SMTP Port
              </label>
              <Input
                type="number"
                value={smtpPort}
                onChange={(e) => setSmtpPort(Number(e.target.value) || 587)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                Sender Email
              </label>
              <Input
                type="email"
                value={smtpUsername}
                onChange={(e) => setSmtpUsername(e.target.value)}
                placeholder="station@gmail.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-fg">
                App Password {smtpHasPassword ? "(Saved)" : ""}
              </label>
              <Input
                type="password"
                value={smtpAppPassword}
                onChange={(e) => setSmtpAppPassword(e.target.value)}
                placeholder={
                  smtpHasPassword
                    ? "Leave blank to keep saved"
                    : "16-char Gmail App Password"
                }
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={testingEmail}
              onClick={handleSendTestEmail}
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {testingEmail ? "Sending Test..." : "Send Test Email"}
              </span>
            </Button>
            <Button type="submit">
              <Save className="h-4 w-4" />
              <span>Save Email Settings</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Local Database & About Absos / Terms & Conditions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="space-y-3.5 p-5">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-accent" />
            <h2 className="font-display text-base font-bold text-fg">
              Local SQLite Storage &amp; Sample Data
            </h2>
          </div>
          <p className="text-sm text-muted">
            All BFP inspection records, renewal history logs, and SMS audit
            trails stay strictly in a local SQLite database file on your station
            computer.
          </p>
          <div>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const count = await seedDemoClients();
                pushToast(
                  "success",
                  `Loaded ${count} sample station records.`
                );
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Load Sample Station Records</span>
            </Button>
          </div>
        </Card>

        <Card className="space-y-3.5 p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-success" />
              <h2 className="font-display text-base font-bold text-fg">
                Privacy, Terms &amp; Absos Attribution
              </h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setTermsOpen(true)}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Read Terms &amp; Conditions</span>
            </Button>
          </div>
          <p className="text-sm text-muted">
            Zero data collection. All station and business records remain 100%
            local on your workstation, and CSV/Excel exports are permanently
            free and unlocked.
          </p>
          <div className="pt-1">
            <AbsosAttribution />
          </div>
        </Card>
      </div>

      {/* Rotated Recovery Key Modal */}
      <Modal
        open={Boolean(freshRecoveryKey)}
        onClose={() => setFreshRecoveryKey(null)}
        windowTitle="Emergency Recovery Key"
        title="New Emergency Recovery Key Generated"
        description="Your previous recovery key has been invalidated. Save this new key in a safe place."
      >
        {freshRecoveryKey && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-center">
              <code className="select-all font-mono text-base font-bold text-fg">
                {freshRecoveryKey}
              </code>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  navigator.clipboard?.writeText(freshRecoveryKey);
                  pushToast("info", "Copied recovery key.");
                }}
              >
                <Copy className="h-4 w-4" />
                <span>Copy Key</span>
              </Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  const saved = await saveRecoveryKeyFile(freshRecoveryKey);
                  if (saved) {
                    pushToast("success", `Saved recovery key to ${saved}`);
                  }
                }}
              >
                <Download className="h-4 w-4" />
                <span>Save Key File (.txt)</span>
              </Button>
              <Button
                variant="primary"
                onClick={() => setFreshRecoveryKey(null)}
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Terms & Conditions Viewer Modal */}
      <Modal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        windowTitle="Absos Software License"
        title="FSAssist Terms and Conditions"
        description="Copyright © 2026 Absos. All rights reserved."
        maxWidthClass="w-[min(640px,95vw)]"
      >
        <div className="space-y-3 text-sm text-fg">
          <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
            <h3 className="font-bold">1. Zero Data Collection</h3>
            <p className="mt-1 text-xs text-muted">
              Absos and the developer do not collect, transmit, track, or store
              any personal data, business owner information, certificates, phone
              numbers, or credentials on any external server.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
            <h3 className="font-bold">2. 100% Local Data Storage</h3>
            <p className="mt-1 text-xs text-muted">
              All records reside strictly in a local SQLite database on this
              computer. Outbound network connections occur only when checking
              GitHub for software updates or when sending emails/SMS through
              accounts and hardware configured by the station.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
            <h3 className="font-bold">3. Protection of the Application</h3>
            <p className="mt-1 text-xs text-muted">
              FSAssist is proprietary software owned by Absos. Reverse
              engineering, tampering with license verification, unauthorized
              redistribution, or sharing station-bound subscription keys across
              installations is prohibited.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
            <h3 className="font-bold">4. Protection of the Developer</h3>
            <p className="mt-1 text-xs text-muted">
              FSAssist is provided &quot;AS IS&quot; without warranties of any
              kind. Absos and the developer are not liable for missed SMS
              reminders due to SIM/carrier/hardware outages or local hardware
              data loss. Users remain responsible for regular local CSV/Excel
              backups and official BFP record verification.
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-2/40 p-3.5">
            <h3 className="font-bold">5. Protection of the User</h3>
            <p className="mt-1 text-xs text-muted">
              The station retains 100% ownership of all entered data. Even if a
              paid Pro subscription expires, viewing existing local records and
              exporting to .CSV and .XLSX remain permanently free and unlocked.
            </p>
          </div>
          <div className="flex items-center justify-between pt-2">
            <AbsosAttribution showVersion={false} />
            <Button variant="primary" onClick={() => setTermsOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
