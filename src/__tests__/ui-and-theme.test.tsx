import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { ThemeProvider, useTheme } from "../theme";
import { Modal } from "../components/ui";
import { ClientModal } from "../components/ClientModal";
import { ClientRecord } from "../types";

describe("Theme persistence & dirty modal protection", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("persists theme selection to fsa-theme and toggles .dark class on html", () => {
    function ThemeToggleTester() {
      const { theme, setTheme } = useTheme();
      return <button onClick={() => setTheme("dark")}>Theme: {theme}</button>;
    }
    render(
      <ThemeProvider>
        <ThemeToggleTester />
      </ThemeProvider>
    );
    fireEvent.click(screen.getByText(/Theme:/));
    expect(localStorage.getItem("fsa-theme")).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("intercepts closing a dirty modal with a Discard unsaved changes confirmation", () => {
    let closed = false;
    render(
      <Modal open={true} onClose={() => { closed = true; }} title="Edit Client" dirty={true}>
        <p>Form body</p>
      </Modal>
    );
    fireEvent.click(screen.getByLabelText("Close modal"));
    expect(closed).toBe(false);
    expect(screen.getByText(/Discard unsaved changes\?/i)).toBeInTheDocument();
  });

  it("test_client_modal_preserves_custom_expiration_date_on_edit", () => {
    const customRecord: ClientRecord = {
      id: 99,
      record_number: "#099",
      id_number: "ID-2025-999",
      business_name: "Custom Expiry Corp",
      owner_name: "Alex Rivera",
      mobile_number: "09175550999",
      io_date_issued: "2025-12-01",
      notice_of_fsi: "Passed",
      inspection_team: "Team Custom",
      fsic_number: "FSIC-25-999",
      fsic_date_issued: "2025-12-12",
      expiration_date: "2027-06-30",
      reminder_status: "PENDING",
      last_reminded_at: null,
      notes: "",
      days_left: 200,
      countdown_badge: "6m 20d left",
      expiry_bucket: "Valid",
      created_at: "",
      updated_at: "",
    };

    render(
      <ClientModal
        open={true}
        onClose={() => {}}
        initialRecord={customRecord}
        onSave={async () => {}}
      />
    );

    expect(screen.getByDisplayValue("2027-06-30")).toBeInTheDocument();
  });
});
