import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach } from "vitest";
import { ThemeProvider, useTheme } from "../theme";
import { Modal } from "../components/ui";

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
});
