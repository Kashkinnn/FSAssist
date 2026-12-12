import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  UserPlus,
} from "lucide-react";
import { TitleBar } from "./TitleBar";
import { AbsosAttribution } from "./AbsosAttribution";
import { Button, Card, Input, useToast } from "./ui";
import { useTheme } from "../theme";
import {
  loginAdmin,
  registerAdmin,
  requestPasswordResetCode,
  resetPasswordWithCode,
  resetPasswordWithRecoveryKey,
  saveRecoveryKeyFile,
} from "../lib/api";
import { AuthStatus } from "../types";

type ResetTab = "EMAIL" | "SMS" | "RECOVERY_KEY";

export function AuthGate({
  authStatus,
  stationLocation,
  pendingRecoveryKey,
  onClearPendingRecoveryKey,
  onAuthChanged,
  onManualUpdateCheck,
  checkingUpdate,
  updateAvailableVersion,
}: {
  authStatus: AuthStatus;
  stationLocation: string;
  pendingRecoveryKey: string | null;
  onClearPendingRecoveryKey: () => void;
  onAuthChanged: (status: AuthStatus, newRecoveryKey?: string) => void;
  onManualUpdateCheck: () => void;
  checkingUpdate: boolean;
  updateAvailableVersion: string | null;
}) {
  const { pushToast } = useToast();
  const { resolvedTheme, setTheme } = useTheme();

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Registration form state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showSmtpSetup, setShowSmtpSetup] = useState(false);
  const [smtpHost, setSmtpHost] = useState("smtp.gmail.com");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");

  // Forgot password state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetTab, setResetTab] = useState<ResetTab>("EMAIL");
  const [resetCode, setResetCode] = useState("");
  const [recoveryKeyInput, setRecoveryKeyInput] = useState("");
  const [newResetPassword, setNewResetPassword] = useState("");
  const [sendingCode, setSendingCode] = useState(false);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      pushToast("error", "Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await registerAdmin({
        display_name: displayName,
        username,
        email,
        mobile_number: mobileNumber,
        password,
        smtp:
          smtpUser.trim() || smtpPass.trim()
            ? {
                host: smtpHost,
                port: smtpPort,
                username: smtpUser,
                app_password: smtpPass,
                from_name: "FSAssist Local Security",
              }
            : null,
      });
      pushToast(
        "success",
        `Station Admin account created for ${displayName}. Save your Emergency Recovery Key.`
      );
      onAuthChanged(res.status, res.recovery_key);
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const status = await loginAdmin(loginIdentifier, loginPassword);
      pushToast(
        "success",
        `Welcome back, ${status.admin?.display_name || "Station Admin"}.`
      );
      onAuthChanged(status);
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendResetCode = async (channel: "EMAIL" | "SMS") => {
    setSendingCode(true);
    try {
      const msg = await requestPasswordResetCode(channel);
      pushToast("success", msg);
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSendingCode(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (resetTab === "RECOVERY_KEY") {
        const res = await resetPasswordWithRecoveryKey(
          recoveryKeyInput,
          newResetPassword
        );
        pushToast(
          "success",
          "Password updated. A new Emergency Recovery Key has been generated."
        );
        setForgotOpen(false);
        onAuthChanged(res.status, res.recovery_key);
      } else {
        const status = await resetPasswordWithCode(
          resetTab,
          resetCode,
          newResetPassword
        );
        pushToast("success", "Password updated. You are now signed in.");
        setForgotOpen(false);
        onAuthChanged(status);
      }
    } catch (err) {
      pushToast("error", (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-bg text-fg">
      <TitleBar
        subscription={null}
        smsConfig={null}
        stationLocation={stationLocation}
        adminName={null}
      />

      <div className="flex flex-1 flex-col justify-between overflow-y-auto px-5 py-6">
        <div className="my-auto mx-auto w-full max-w-lg">
          {pendingRecoveryKey ? (
            <Card className="space-y-4 p-6 shadow-md">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-success/15 text-success">
                  <ShieldCheck className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="font-display text-lg font-bold text-fg">
                    Save Your Emergency Recovery Key
                  </h1>
                  <p className="text-sm text-muted">
                    Use this offline key to reset your password anytime, even
                    without internet or email access.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-warn/40 bg-warn/10 p-4 text-center">
                <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                  One-Time Emergency Recovery Key
                </div>
                <code
                  data-testid="generated-recovery-key"
                  className="mt-1.5 block select-all font-mono text-lg font-bold tracking-wider text-fg"
                >
                  {pendingRecoveryKey}
                </code>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => {
                    navigator.clipboard?.writeText(pendingRecoveryKey);
                    pushToast("info", "Copied Emergency Recovery Key.");
                  }}
                >
                  <Copy className="h-4 w-4" />
                  <span>Copy Key</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={async () => {
                    const savedPath =
                      await saveRecoveryKeyFile(pendingRecoveryKey);
                    if (savedPath) {
                      pushToast("success", `Saved recovery key to ${savedPath}`);
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  <span>Save Key File (.txt)</span>
                </Button>
              </div>

              <Button
                type="button"
                variant="primary"
                className="w-full"
                onClick={onClearPendingRecoveryKey}
              >
                <span>I Have Saved My Recovery Key — Continue</span>
              </Button>
            </Card>
          ) : !authStatus.has_admin ? (
            <Card className="space-y-5 p-6 shadow-md">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-fg">
                  <UserPlus className="h-5 w-5" />
                </span>
                <div>
                  <h1 className="font-display text-xl font-bold text-fg">
                    Create Station Admin Account
                  </h1>
                  <p className="text-sm text-muted">
                    First-time setup for FSAssist — {stationLocation}. All
                    credentials remain 100% local on this computer.
                  </p>
                </div>
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3.5 text-sm">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="reg-display-name"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Admin Name / Rank *
                    </label>
                    <Input
                      id="reg-display-name"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. SFO2 Marco Reyes"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-username"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Username *
                    </label>
                    <Input
                      id="reg-username"
                      required
                      minLength={3}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. admin.poblacion"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="reg-email"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Recovery Email *
                    </label>
                    <Input
                      id="reg-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="station.admin@gmail.com"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-mobile"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Admin Mobile (SMS Reset)
                    </label>
                    <Input
                      id="reg-mobile"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="09175550100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="reg-password"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Password (8+ chars) *
                    </label>
                    <div className="relative">
                      <Input
                        id="reg-password"
                        type={showRegPassword ? "text" : "password"}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Create strong password"
                        className="pr-9"
                      />
                      <button
                        type="button"
                        aria-label="Toggle password visibility"
                        onClick={() => setShowRegPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
                      >
                        {showRegPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="reg-confirm-password"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Confirm Password *
                    </label>
                    <Input
                      id="reg-confirm-password"
                      type={showRegPassword ? "text" : "password"}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface-2/40 p-3">
                  <button
                    type="button"
                    onClick={() => setShowSmtpSetup((v) => !v)}
                    className="flex w-full items-center justify-between text-left text-xs font-semibold text-fg"
                  >
                    <span className="flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-accent" />
                      <span>
                        Optional: Configure Local Email (SMTP) for Email Reset
                        Codes
                      </span>
                    </span>
                    {showSmtpSetup ? (
                      <ChevronUp className="h-4 w-4 text-muted" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted" />
                    )}
                  </button>

                  {showSmtpSetup && (
                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-muted">
                          SMTP Host
                        </label>
                        <Input
                          value={smtpHost}
                          onChange={(e) => setSmtpHost(e.target.value)}
                          placeholder="smtp.gmail.com"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-muted">
                          Port
                        </label>
                        <Input
                          type="number"
                          value={smtpPort}
                          onChange={(e) =>
                            setSmtpPort(Number(e.target.value) || 587)
                          }
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-muted">
                          Sender Email
                        </label>
                        <Input
                          value={smtpUser}
                          onChange={(e) => setSmtpUser(e.target.value)}
                          placeholder="station@gmail.com"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-muted">
                          Gmail / SMTP App Password
                        </label>
                        <Input
                          type="password"
                          value={smtpPass}
                          onChange={(e) => setSmtpPass(e.target.value)}
                          placeholder="16-char App Password"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={submitting}
                >
                  <UserPlus className="h-4 w-4" />
                  <span>
                    {submitting
                      ? "Creating Account..."
                      : "Create Admin Account"}
                  </span>
                </Button>
              </form>
            </Card>
          ) : forgotOpen ? (
            <Card className="space-y-4 p-6 shadow-md">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent">
                    <KeyRound className="h-5 w-5" />
                  </span>
                  <div>
                    <h1 className="font-display text-lg font-bold text-fg">
                      Reset Station Admin Password
                    </h1>
                    <p className="text-xs text-muted">
                      Verify using Email Code, Station SIM SMS Code, or your
                      Emergency Recovery Key.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setForgotOpen(false)}
                >
                  Back to Sign In
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-2 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setResetTab("EMAIL")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                    resetTab === "EMAIL"
                      ? "bg-surface text-accent shadow-sm"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetTab("SMS")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                    resetTab === "SMS"
                      ? "bg-surface text-accent shadow-sm"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>SMS Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetTab("RECOVERY_KEY")}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                    resetTab === "RECOVERY_KEY"
                      ? "bg-surface text-accent shadow-sm"
                      : "text-muted hover:text-fg"
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Recovery Key</span>
                </button>
              </div>

              <form onSubmit={handleResetSubmit} className="space-y-3.5 text-sm">
                {resetTab === "EMAIL" && (
                  <div className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs">
                    {authStatus.smtp_configured ? (
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          Send a 6-digit code to{" "}
                          <strong className="text-fg">
                            {authStatus.admin?.masked_email}
                          </strong>
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={sendingCode}
                          onClick={() => handleSendResetCode("EMAIL")}
                        >
                          {sendingCode ? "Sending..." : "Send Email Code"}
                        </Button>
                      </div>
                    ) : (
                      <div className="text-muted">
                        Local SMTP email was not configured yet. Use{" "}
                        <strong className="text-fg">SMS Code</strong> (if station
                        phone/modem is connected) or{" "}
                        <strong className="text-fg">Recovery Key</strong>.
                      </div>
                    )}
                  </div>
                )}

                {resetTab === "SMS" && (
                  <div className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs">
                    {authStatus.sms_hardware_ready ? (
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          Text a 6-digit code via station SIM to{" "}
                          <strong className="text-fg">
                            {authStatus.admin?.masked_mobile}
                          </strong>
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={sendingCode}
                          onClick={() => handleSendResetCode("SMS")}
                        >
                          {sendingCode ? "Sending..." : "Send SMS Code"}
                        </Button>
                      </div>
                    ) : (
                      <div className="text-muted">
                        No real station SMS hardware is connected (or no admin
                        mobile number was saved). Use{" "}
                        <strong className="text-fg">Email Code</strong> or{" "}
                        <strong className="text-fg">Recovery Key</strong>.
                      </div>
                    )}
                  </div>
                )}

                {resetTab === "RECOVERY_KEY" ? (
                  <div>
                    <label
                      htmlFor="reset-recovery-key"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      Emergency Recovery Key *
                    </label>
                    <Input
                      id="reset-recovery-key"
                      required
                      value={recoveryKeyInput}
                      onChange={(e) => setRecoveryKeyInput(e.target.value)}
                      placeholder="FSA-REC-XXXX-XXXX-XXXX"
                      className="font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="reset-6digit-code"
                      className="mb-1 block text-xs font-semibold text-fg"
                    >
                      6-Digit Verification Code *
                    </label>
                    <Input
                      id="reset-6digit-code"
                      required
                      maxLength={6}
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="123456"
                      className="font-mono tracking-widest"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reset-new-password"
                    className="mb-1 block text-xs font-semibold text-fg"
                  >
                    New Password (8+ chars) *
                  </label>
                  <Input
                    id="reset-new-password"
                    type="password"
                    required
                    minLength={8}
                    value={newResetPassword}
                    onChange={(e) => setNewResetPassword(e.target.value)}
                    placeholder="Enter new password"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={submitting}
                >
                  <KeyRound className="h-4 w-4" />
                  <span>
                    {submitting ? "Updating Password..." : "Reset Password"}
                  </span>
                </Button>
              </form>
            </Card>
          ) : (
            <Card className="space-y-5 p-6 shadow-md">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-fg">
                  <Flame className="h-6 w-6" />
                </span>
                <div>
                  <h1 className="font-display text-xl font-bold text-fg">
                    Sign In to FSAssist
                  </h1>
                  <p className="text-sm text-muted">
                    {stationLocation} • Enter your Station Admin credentials to
                    unlock records.
                  </p>
                </div>
              </div>

              <form onSubmit={handleLoginSubmit} className="space-y-4 text-sm">
                <div>
                  <label
                    htmlFor="login-identifier"
                    className="mb-1 block text-xs font-semibold text-fg"
                  >
                    Username or Email
                  </label>
                  <Input
                    id="login-identifier"
                    required
                    autoFocus
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    placeholder={
                      authStatus.admin?.username || "Username or email"
                    }
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="text-xs font-semibold text-fg"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setForgotOpen(true)}
                      className="text-xs font-semibold text-accent hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Input
                      id="login-password"
                      type={showLoginPassword ? "text" : "password"}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter password"
                      className="pr-9"
                    />
                    <button
                      type="button"
                      aria-label="Toggle password visibility"
                      onClick={() => setShowLoginPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-fg"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={submitting}
                >
                  <LogIn className="h-4 w-4" />
                  <span>
                    {submitting ? "Signing In..." : "Sign In"}
                  </span>
                </Button>

                <div className="flex items-center justify-center gap-1.5 text-xs text-muted">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Protected Local SQLite Station Database</span>
                </div>
              </form>
            </Card>
          )}
        </div>

        {/* Bottom bar with bottom-left-most Absos attribution & right quick controls */}
        <div className="mt-6 flex flex-wrap items-end justify-between gap-4 pt-2">
          <AbsosAttribution />

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={checkingUpdate}
              onClick={onManualUpdateCheck}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
              />
              <span>
                {updateAvailableVersion
                  ? `Update Available (v${updateAvailableVersion})`
                  : "Check for Updates"}
              </span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label="Toggle light and dark mode"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4 text-warn" />
              ) : (
                <Moon className="h-4 w-4 text-accent" />
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
