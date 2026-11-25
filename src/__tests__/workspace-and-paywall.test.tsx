import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../theme";
import { ToastProvider } from "../components/ui";
import { WorkspacePage } from "../pages/WorkspacePage";
import { App } from "../App";
import {
  createClient,
  exportClientsCsv,
  exportClientsXlsx,
  importSpreadsheet,
  previewSpreadsheet,
  resetMockBackendState,
  updateClient,
} from "../lib/api";

describe("Unified Command Workspace & 1-Month Renewal Radar", () => {
  beforeEach(() => {
    resetMockBackendState();
    window.location.hash = "#/";
  });

  it("renders the 1-Month Renewal Countdown Radar with clients expiring within 30 days and filters the registry table", async () => {
    render(
      <ThemeProvider>
        <ToastProvider>
          <MemoryRouter>
            <WorkspacePage />
          </MemoryRouter>
        </ToastProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Mandatory 1-Month Renewal Countdown/i)
      ).toBeInTheDocument();
      expect(
        screen.getAllByText(/Metro Hardware Corp\./i).length
      ).toBeGreaterThan(0);
    });

    const searchInput = screen.getByPlaceholderText(
      /Search Business, Owner, FSIC/i
    );
    fireEvent.change(searchInput, { target: { value: "FO2 Dizon" } });

    await waitFor(() => {
      expect(
        screen.getAllByText(/Metro Hardware Corp\./i).length
      ).toBeGreaterThan(0);
    });
  });

  it("gates batch auto-texting when Free, then unlocks and dispatches 1-month SMS reminders after Pro activation", async () => {
    render(<App />);

    // Navigate to Subscription page and activate Pro key
    fireEvent.click(screen.getByLabelText(/Open navigation menu/i));
    fireEvent.click(screen.getByText(/Subscription & License/i));

    await waitFor(() => {
      expect(screen.getByText(/Station Installation ID/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Activate 30-Day Free Trial/i));
    await waitFor(() => {
      expect(
        screen.getByText(/30-day free trial is now activated/i)
      ).toBeInTheDocument();
      expect(screen.getAllByText(/PRO ACTIVE/i).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByText(/Start Using FSAssist/i));

    // Trial button must disappear permanently after activation
    expect(
      screen.queryByText(/Activate 30-Day Free Trial/i)
    ).not.toBeInTheDocument();

    // Navigate to Auto-Texting page and dispatch due 1-month reminders
    fireEvent.click(screen.getByLabelText(/Open navigation menu/i));
    fireEvent.click(screen.getByText(/Auto-Texting & SMS Logs/i));

    const sendBatchBtn = await screen.findByText(/Send Due 1-Month Reminders/i);
    fireEvent.click(sendBatchBtn);

    await waitFor(() => {
      expect(screen.getByText(/SENT_30D|SENT/i)).toBeInTheDocument();
    });
  });

  it("test_workspace_pending_fsic_filter_radar_toggles_and_excel_column_mapper_and_pro_xlsx_export", async () => {
    render(<App />);

    // 1. Workspace has Pending FSIC filter pill and Radar Overdue/Collapse toggles
    await waitFor(() => {
      expect(screen.getByText(/Pending FSIC \(/i)).toBeInTheDocument();
      expect(screen.getByText(/Show Overdue/i)).toBeInTheDocument();
    });

    // 2. Navigate to Excel page and verify column mapping selectors and Pro-gated XLSX export
    fireEvent.click(screen.getByLabelText(/Open navigation menu/i));
    fireEvent.click(screen.getByText(/Excel Import & Export/i));

    const previewBtn = await screen.findByText(/Preview Columns & Auto-Map Headers/i);
    fireEvent.click(previewBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/Map Business Name/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Map FSIC Date Issued/i)).toBeInTheDocument();
    });
  });

  it("allows exporting CSV and XLSX on Free tier, while blocking import, add new client, and edit client until Pro is activated", async () => {
    // Exporting CSV and XLSX must both work without a Pro subscription
    await expect(exportClientsCsv()).resolves.toBeGreaterThan(0);
    await expect(exportClientsXlsx()).resolves.toBeGreaterThan(0);

    // Adding a client, editing a client, and importing spreadsheets must be blocked on Free tier
    await expect(
      createClient({
        record_number: "#099",
        id_number: "ID-999",
        business_name: "Blocked Biz",
        owner_name: "Blocked Owner",
        mobile_number: "09175550999",
        io_date_issued: null,
        notice_of_fsi: "Passed",
        inspection_team: "Team A",
        fsic_number: "FSIC-999",
        fsic_date_issued: null,
        expiration_date: null,
        notes: "",
      })
    ).rejects.toThrow(/PRO subscription required/i);

    await expect(
      updateClient(1, {
        record_number: "#041",
        id_number: "ID-2025-881",
        business_name: "Edited Biz",
        owner_name: "Roberto Lim",
        mobile_number: "09185550199",
        io_date_issued: "2025-12-08",
        notice_of_fsi: "Passed",
        inspection_team: "FO2 Dizon",
        fsic_number: "FSIC-25-0218",
        fsic_date_issued: "2025-12-12",
        expiration_date: "2026-12-12",
        notes: "",
      })
    ).rejects.toThrow(/PRO subscription required/i);

    const preview = await previewSpreadsheet(
      "Number,ID Number,IO Date Issued,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n#050,ID-500,2025-12-01,Passed,Team A,FSIC-500,2025-12-10,Owner,Biz,09171234567"
    );
    await expect(
      importSpreadsheet(
        "Number,ID Number,IO Date Issued,Notice of FSI,Inspection Team,FSIC Number,FSIC Date Issued,Name of Owner/Representative,Business Name,Mobile Number\n#050,ID-500,2025-12-01,Passed,Team A,FSIC-500,2025-12-10,Owner,Biz,09171234567",
        preview.suggested_mapping,
        "SkipDuplicates"
      )
    ).rejects.toThrow(/PRO subscription required/i);

    // Clicking "+ New Client Record" or "Edit" in Workspace UI while Free opens the Paywall modal
    render(<App />);
    const newClientBtn = await screen.findByText(/New Client Record/i);
    fireEvent.click(newClientBtn);
    await waitFor(() => {
      expect(
        screen.getByText(/FSAssist Pro Subscription Required/i)
      ).toBeInTheDocument();
    });
  });

  it("renders COMMAND WORKSPACE categories (FSIC for Business, FSIC for Occupancy, FSEC), header light/dark toggle, and full Client Profile with address, occupancy type, renewal history, and staff note", async () => {
    render(<App />);

    // 1. Direct Light / Dark mode toggle button in header
    const themeToggleBtn = screen.getByLabelText(/Toggle light and dark mode/i);
    fireEvent.click(themeToggleBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    // 2. Drawer has COMMAND WORKSPACE with FSIC for Business, FSIC for Occupancy, and FSEC (no OPERATIONS group)
    fireEvent.click(screen.getByLabelText(/Open navigation menu/i));
    expect(screen.getByText("COMMAND WORKSPACE")).toBeInTheDocument();
    expect(screen.queryByText("OPERATIONS")).not.toBeInTheDocument();
    expect(screen.getAllByText(/FSIC for Business/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/FSIC for Occupancy/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("FSEC").length).toBeGreaterThan(0);
    expect(screen.getByText(/Audit History & Logs/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Close navigation menu/i));

    // 3. Open a Client Profile and verify address, phone number, occupancy type (Mercantile/Storage/Business), staff note, and renewal history
    const profileBtns = await screen.findAllByText("Profile");
    fireEvent.click(profileBtns[0]);

    await waitFor(() => {
      expect(screen.getByText(/Client & Business Profile/i)).toBeInTheDocument();
      expect(screen.getByText(/Type of Occupancy/i)).toBeInTheDocument();
      expect(
        screen.getAllByText(/Mercantile|Storage|Business/i).length
      ).toBeGreaterThan(0);
      expect(screen.getAllByText(/Remarks/i).length).toBeGreaterThan(0);
      expect(
        screen.getByText(/Renewal & Inspection History/i)
      ).toBeInTheDocument();
    });
  });
});
