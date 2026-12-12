import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { App } from "../App";
import {
  changeAdminPassword,
  checkGithubUpdate,
  createMockResetCodeForTesting,
  getAuthStatus,
  listClients,
  loginAdmin,
  logoutAdmin,
  promptAndExportCsv,
  promptAndExportXlsx,
  registerAdmin,
  requestPasswordResetCode,
  resetMockBackendState,
  resetPasswordWithCode,
  resetPasswordWithRecoveryKey,
  saveSmsConfig,
  saveSmtpConfig,
  setMockSaveDialogResolver,
  setMockUpdateCheckResponse,
} from "../lib/api";

describe("Station Admin Auth, 3-Way Password Reset, Save-As Exports & GitHub Updater API", () => {
  beforeEach(() => {
    resetMockBackendState({ unauthenticated: true });
  });

  it("enforces first-run registration, blocks unauthenticated data reads, and handles login/logout/password change", async () => {
    const initial = await getAuthStatus();
    expect(initial.has_admin).toBe(false);
    expect(initial.is_authenticated).toBe(false);

    await expect(listClients({})).rejects.toThrow(/Authentication required/i);

    const reg = await registerAdmin({
      display_name: "SFO2 Marco Reyes",
      username: "Admin.Poblacion",
      email: "marco.reyes@bfp.gov.ph",
      mobile_number: "09175550100",
      password: "FireStation#2026",
      smtp: null,
    });

    expect(reg.recovery_key).toMatch(/^FSA-REC-/);
    expect(reg.status.has_admin).toBe(true);
    expect(reg.status.is_authenticated).toBe(true);

    const clients = await listClients({});
    expect(clients.length).toBeGreaterThan(0);

    // Log out locks access again
    const afterLogout = await logoutAdmin();
    expect(afterLogout.is_authenticated).toBe(false);
    await expect(listClients({})).rejects.toThrow(/Authentication required/i);

    // Wrong password rejected
    await expect(
      loginAdmin("admin.poblacion", "WrongPass#1")
    ).rejects.toThrow(/Invalid/i);

    // Valid login succeeds
    const afterLogin = await loginAdmin(
      "marco.reyes@bfp.gov.ph",
      "FireStation#2026"
    );
    expect(afterLogin.is_authenticated).toBe(true);

    // Change password
    await changeAdminPassword("FireStation#2026", "UpdatedBlaze#2027");
    await logoutAdmin();
    await expect(
      loginAdmin("admin.poblacion", "FireStation#2026")
    ).rejects.toThrow();
    const relogin = await loginAdmin("admin.poblacion", "UpdatedBlaze#2027");
    expect(relogin.is_authenticated).toBe(true);
  });

  it("handles 3-way password recovery: blocks SMS reset in Simulator mode, enforces 5-attempt lockout on 6-digit codes, and rotates Emergency Recovery Keys", async () => {
    const reg = await registerAdmin({
      display_name: "SFO1 Cruz",
      username: "cruz",
      email: "cruz@bfp.gov.ph",
      mobile_number: "09175550199",
      password: "InitialPassword#1",
      smtp: null,
    });
    await logoutAdmin();

    // 1. Simulator SMS mode rejects unauthenticated SMS reset without leaking code
    await expect(requestPasswordResetCode("SMS")).rejects.toThrow(
      /Simulator|hardware/i
    );

    // 2. When real SMS hardware or SMTP is configured, code reset works and locks out after 5 bad guesses
    await loginAdmin("cruz", "InitialPassword#1");
    await saveSmsConfig({
      mode: "AndroidHttpBridge",
      auto_send_enabled: false,
      template: "Test",
      android_bridge_url: "http://192.168.1.50:8082/message",
      android_bridge_token: "",
      gsm_port: "/dev/ttyUSB0",
      gsm_baud: 115200,
      throttle_ms: 5000,
    });
    await saveSmtpConfig({
      host: "smtp.gmail.com",
      port: 587,
      username: "station@gmail.com",
      app_password: "abcd efgh ijkl mnop",
      from_name: "FSAssist Security",
    });
    await logoutAdmin();

    const lockedCode = createMockResetCodeForTesting("EMAIL");
    for (let i = 0; i < 5; i++) {
      await expect(
        resetPasswordWithCode("EMAIL", "000000", "NewPass#2027")
      ).rejects.toThrow();
    }
    await expect(
      resetPasswordWithCode("EMAIL", lockedCode, "NewPass#2027")
    ).rejects.toThrow(/expired|exceeded|invalidated/i);

    const validCode = createMockResetCodeForTesting("EMAIL");
    const resetViaCode = await resetPasswordWithCode(
      "EMAIL",
      validCode,
      "CodeResetPass#2027"
    );
    expect(resetViaCode.is_authenticated).toBe(true);
    await logoutAdmin();

    // 3. Emergency Recovery Key resets password and rotates the key
    const rotated = await resetPasswordWithRecoveryKey(
      reg.recovery_key.toLowerCase(),
      "KeyResetPass#2028"
    );
    expect(rotated.status.is_authenticated).toBe(true);
    expect(rotated.recovery_key).not.toBe(reg.recovery_key);

    await logoutAdmin();
    await expect(
      resetPasswordWithRecoveryKey(reg.recovery_key, "AnotherPass#2029")
    ).rejects.toThrow();
  });

  it("prompts where to save CSV and XLSX exports and handles user cancellation cleanly", async () => {
    resetMockBackendState(); // authenticated default for workspace convenience

    // User cancels Save-As window -> cancelled: true, count: 0
    setMockSaveDialogResolver(async () => null);
    const cancelledCsv = await promptAndExportCsv();
    expect(cancelledCsv).toEqual({
      cancelled: true,
      count: 0,
      path: null,
    });

    // User picks destination path -> writes export and returns path + record count
    setMockSaveDialogResolver(async (defaultName) => `C:\\Users\\BFP\\Desktop\\${defaultName}`);
    const savedCsv = await promptAndExportCsv();
    expect(savedCsv.cancelled).toBe(false);
    expect(savedCsv.count).toBeGreaterThan(0);
    expect(savedCsv.path).toContain(".csv");

    const savedXlsx = await promptAndExportXlsx();
    expect(savedXlsx.cancelled).toBe(false);
    expect(savedXlsx.count).toBeGreaterThan(0);
    expect(savedXlsx.path).toContain(".xlsx");
  });

  it("checks GitHub releases for available updates", async () => {
    setMockUpdateCheckResponse({
      current_version: "0.2.0",
      latest_version: "0.3.0",
      update_available: true,
      release_title: "FSAssist v0.3.0",
      release_notes: "UI improvements and bug fixes",
      published_at: "2026-12-20T00:00:00Z",
      asset_name: "FSAssist_0.3.0_x64-setup.exe",
      asset_url:
        "https://github.com/Kashkinnn/FSAssist/releases/download/v0.3.0/FSAssist_0.3.0_x64-setup.exe",
      asset_size: 7200000,
      checksum_url: null,
      html_url: "https://github.com/Kashkinnn/FSAssist/releases/tag/v0.3.0",
    });

    const res = await checkGithubUpdate();
    expect(res.update_available).toBe(true);
    expect(res.latest_version).toBe("0.3.0");
    expect(res.asset_name).toBe("FSAssist_0.3.0_x64-setup.exe");
  });

  it("renders AuthGate first-run registration, Absos bottom-left logo & copyright, logout lock, and Recovery Key forgot-password UI flow with zero emojis", async () => {
    window.location.hash = "#/";
    render(<App />);

    // First run shows Create Station Admin Account + Absos logo & copyright
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Create Station Admin Account/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByAltText("Absos Logo")).toBeInTheDocument();
    expect(
      screen.getByText(/© 2026 Absos\. All rights reserved\./i)
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Admin Name \/ Rank/i), {
      target: { value: "SFO2 Marco Reyes" },
    });
    fireEvent.change(screen.getByLabelText(/^Username/i), {
      target: { value: "admin.poblacion" },
    });
    fireEvent.change(screen.getByLabelText(/Recovery Email/i), {
      target: { value: "marco.reyes@bfp.gov.ph" },
    });
    fireEvent.change(screen.getByLabelText(/Admin Mobile/i), {
      target: { value: "09175550100" },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: "FireStation#2026" },
    });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: "FireStation#2026" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Create Admin Account/i })
    );

    // Emergency Recovery Key dialog appears
    const keyCodeEl = await screen.findByTestId("generated-recovery-key");
    const savedRecoveryKey = keyCodeEl.textContent || "";
    expect(savedRecoveryKey).toMatch(/^FSA-REC-/);

    fireEvent.click(
      screen.getByRole("button", {
        name: /I Have Saved My Recovery Key/i,
      })
    );

    // Now inside main workspace with persistent left sidebar + Absos bottom-left attribution
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Business Permits \(FSIC\)/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByAltText("Absos Logo")).toBeInTheDocument();

    // Ensure ZERO Unicode emojis exist anywhere in rendered UI
    expect(/\p{Emoji_Presentation}/u.test(document.body.textContent || "")).toBe(
      false
    );

    // Click Log Out in sidebar -> returns to Sign In gate
    fireEvent.click(screen.getByRole("button", { name: /Log Out/i }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Sign In to FSAssist/i })
      ).toBeInTheDocument();
    });

    // Forgot password -> Recovery Key tab -> reset password
    fireEvent.click(screen.getByRole("button", { name: /Forgot password\?/i }));
    fireEvent.click(screen.getByRole("button", { name: /Recovery Key/i }));

    fireEvent.change(screen.getByLabelText(/Emergency Recovery Key/i), {
      target: { value: savedRecoveryKey },
    });
    fireEvent.change(screen.getByLabelText(/^New Password/i), {
      target: { value: "NewStationPass#2027" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Reset Password/i })
    );

    // Rotated key confirmation shown, then workspace opens
    const dismissRotated = await screen.findByRole("button", {
      name: /I Have Saved My Recovery Key/i,
    });
    fireEvent.click(dismissRotated);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Business Permits \(FSIC\)/i })
      ).toBeInTheDocument();
    });
  });

  it("checks GitHub for updates on startup and when Check for Updates button is pressed, and triggers Save-As popup on Export buttons", async () => {
    resetMockBackendState(); // pre-authenticated admin
    window.location.hash = "#/";
    setMockUpdateCheckResponse({
      current_version: "0.2.0",
      latest_version: "0.3.0",
      update_available: true,
      release_title: "FSAssist v0.3.0",
      release_notes: "Faster search and new reports",
      published_at: "2026-12-20T00:00:00Z",
      asset_name: "FSAssist_0.3.0_x64-setup.exe",
      asset_url:
        "https://github.com/Kashkinnn/FSAssist/releases/download/v0.3.0/FSAssist_0.3.0_x64-setup.exe",
      asset_size: 7200000,
      checksum_url: null,
      html_url: "https://github.com/Kashkinnn/FSAssist/releases/tag/v0.3.0",
    });

    render(<App />);

    // Startup auto-update check opens UpdateModal
    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          name: /New Update Available — v0\.3\.0/i,
        })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Remind Me Later/i }));

    // Manual Check for Updates button in sidebar re-opens UpdateModal
    fireEvent.click(
      screen.getByRole("button", { name: /Check for Updates|Update Available/i })
    );
    await waitFor(() => {
      expect(screen.getByText(/Download & Install Update/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Remind Me Later/i }));

    // Export Excel button on workspace opens Save-As resolver and toasts chosen path
    let askedExtension = "";
    setMockSaveDialogResolver(async (defaultName, ext) => {
      askedExtension = ext;
      return `D:\\StationExports\\${defaultName}`;
    });

    fireEvent.click(screen.getByRole("button", { name: /Export Excel/i }));
    await waitFor(() => {
      expect(askedExtension).toBe("xlsx");
      expect(
        screen.getByText(/D:\\StationExports\\/i)
      ).toBeInTheDocument();
    });
  });
});
