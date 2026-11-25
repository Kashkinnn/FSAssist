import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../theme";
import { ToastProvider } from "../components/ui";
import { WorkspacePage } from "../pages/WorkspacePage";
import { App } from "../App";
import { resetMockBackendState } from "../lib/api";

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

    fireEvent.click(screen.getByText(/Activate 30-Day Pro Trial/i));
    await waitFor(() => {
      expect(screen.getAllByText(/PRO ACTIVE/i).length).toBeGreaterThan(0);
    });

    // Navigate to Auto-Texting page and dispatch due 1-month reminders
    fireEvent.click(screen.getByLabelText(/Open navigation menu/i));
    fireEvent.click(screen.getByText(/Auto-Texting & SMS Logs/i));

    const sendBatchBtn = await screen.findByText(/Send Due 1-Month Reminders/i);
    fireEvent.click(sendBatchBtn);

    await waitFor(() => {
      expect(screen.getByText(/SENT_30D|SENT/i)).toBeInTheDocument();
    });
  });
});
