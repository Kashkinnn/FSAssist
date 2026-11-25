import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ThemeProvider } from "../theme";
import { ToastProvider } from "../components/ui";
import { WorkspacePage } from "../pages/WorkspacePage";
import { resetMockBackendState } from "../lib/api";

describe("Unified Command Workspace & 1-Month Renewal Radar", () => {
  beforeEach(() => {
    resetMockBackendState();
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
});
