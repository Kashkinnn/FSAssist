import React from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./theme";
import { ToastProvider } from "./components/ui";
import { Layout } from "./components/Layout";
import { WorkspacePage } from "./pages/WorkspacePage";
import { SmsPage } from "./pages/SmsPage";
import { ExcelPage } from "./pages/ExcelPage";
import { ReportsPage } from "./pages/ReportsPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { SubscriptionPage } from "./pages/SubscriptionPage";
import { SettingsPage } from "./pages/SettingsPage";

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <HashRouter>
          <Layout>
            <Routes>
              <Route
                path="/"
                element={<WorkspacePage certificateType="FSIC_BUSINESS" />}
              />
              <Route
                path="/fsic-occupancy"
                element={<WorkspacePage certificateType="FSIC_OCCUPANCY" />}
              />
              <Route
                path="/fsec"
                element={<WorkspacePage certificateType="FSEC" />}
              />
              <Route path="/sms" element={<SmsPage />} />
              <Route path="/excel" element={<ExcelPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/audit-logs" element={<AuditLogsPage />} />
              <Route path="/subscription" element={<SubscriptionPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Routes>
          </Layout>
        </HashRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
