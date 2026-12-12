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

describe("Revamped Workspace, Persistent Left Sidebar & 30-Day Renewal Radar", () => {
  beforeEach(() => {
    resetMockBackendState();
    window.location.hash = "#/";
  });

  it("renders Expiring Within 30 Days radar with due clients and filters the 4-column registry table", async () => {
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
        screen.getByText(/Expiring Within 30 Days/i)
      ).toBeInTheDocument();
      expect(
        screen.getAllByText(/Metro Hardware Corp\./i).length
      ).toBeGreaterThan(0);
    });

    const searchInput = screen.getByPlaceholderText(
      /Search business, owner, certificate/i
    );
    fireEvent.change(searchInput, { target: { value: "FO2 Dizon" } });

    await waitFor(() => {
      expect(
        screen.getAllByText(/Metro Hardware Corp\./i).length
      ).toBeGreaterThan(0);
    });
  });

  it("gates batch SMS reminders when Free, then unlocks and dispatches after Pro activation via Persistent Left Sidebar", async () => {
    render(<App />);

    // Persistent sidebar links directly without needing a hamburger menu
    const subLink = await screen.findByRole("link", { name: /Subscription/i });
    fireEvent.click(subLink);

    await waitFor(() => {
      expect(screen.getByText(/Station Installation ID/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Start 30-Day Free Trial/i));
    await waitFor(() => {
      expect(
        screen.getByText(/30-day free trial is now activated/i)
      ).toBeInTheDocument();
      expect(screen.getAllByText(/PRO Active/i).length).toBeGreaterThan(0);
    });
    fireEvent.click(screen.getByText(/Start Using FSAssist/i));

    expect(
      screen.queryByText(/Start 30-Day Free Trial/i)
    ).not.toBeInTheDocument();

    // Navigate directly in sidebar to SMS Reminders
    fireEvent.click(screen.getByRole("link", { name: /SMS Reminders/i }));

    const sendBatchBtn = await screen.findByRole("button", {
      name: /Send Due Texts/i,
    });
    fireEvent.click(sendBatchBtn);

    await waitFor(() => {
      expect(screen.getAllByText("SENT").length).toBeGreaterThan(0);
    });
  });

  it("supports workspace filter tabs, overdue toggle, and Import & Export column mapping", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Pending FSIC \(/i)).toBeInTheDocument();
      expect(screen.getByText(/Include Overdue/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("link", { name: /Import & Export/i }));

    const previewBtn = await screen.findByRole("button", {
      name: /Preview & Match Columns/i,
    });
    fireEvent.click(previewBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/Business Name/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Date of FSIC Issued/i)).toBeInTheDocument();
    });
  });

  it("allows exporting CSV and XLSX on Free tier, while blocking import, add record, and edit until Pro is activated", async () => {
    await expect(exportClientsCsv()).resolves.toBeGreaterThan(0);
    await expect(exportClientsXlsx()).resolves.toBeGreaterThan(0);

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

    render(<App />);
    const addRecordBtn = await screen.findByRole("button", {
      name: /Add Record/i,
    });
    fireEvent.click(addRecordBtn);
    await waitFor(() => {
      expect(
        screen.getByText(/FSAssist Pro Subscription Required/i)
      ).toBeInTheDocument();
    });
  });

  it("renders persistent sidebar categories, theme toggle, More actions menu, and Client Profile modal", async () => {
    render(<App />);

    const themeToggleBtn = await screen.findByLabelText(
      /Toggle light and dark mode/i
    );
    fireEvent.click(themeToggleBtn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    expect(screen.getByText("CERTIFICATES")).toBeInTheDocument();
    expect(screen.getByText("STATION TOOLS")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Business Permits \(FSIC\)/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Occupancy Permits/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Building Clearances \(FSEC\)/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Activity & Audit Logs/i })
    ).toBeInTheDocument();

    // Open More actions menu on first row -> View Full Profile
    const moreBtns = await screen.findAllByLabelText(/More actions for/i);
    fireEvent.click(moreBtns[0]);
    fireEvent.click(screen.getByText(/View Full Profile/i));

    await waitFor(() => {
      expect(screen.getByText(/Client & Business Profile/i)).toBeInTheDocument();
      expect(screen.getByText(/Type of Occupancy/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Renewal & Inspection History/i)
      ).toBeInTheDocument();
    });
  });
});
