import React, { useEffect, useState } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "./theme";
import { ToastProvider, useToast } from "./components/ui";
import { Layout } from "./components/Layout";
import { AuthGate } from "./components/AuthGate";
import { UpdateModal } from "./components/UpdateModal";
import { WorkspacePage } from "./pages/WorkspacePage";
import { SmsPage } from "./pages/SmsPage";
import { ExcelPage } from "./pages/ExcelPage";
import { ReportsPage } from "./pages/ReportsPage";
import { AuditLogsPage } from "./pages/AuditLogsPage";
import { SubscriptionPage } from "./pages/SubscriptionPage";
import { SettingsPage } from "./pages/SettingsPage";
import {
  checkGithubUpdate,
  getAuthStatus,
  getStationLocation,
  logoutAdmin,
  subscribeStateChange,
} from "./lib/api";
import { AuthStatus, UpdateCheckResult } from "./types";

function AppShell() {
  const { pushToast } = useToast();
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [stationLocation, setStationLocation] = useState("Local Fire Station");
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(
    null
  );
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const refreshShell = async () => {
    const [auth, loc] = await Promise.all([
      getAuthStatus(),
      getStationLocation(),
    ]);
    setAuthStatus(auth);
    setStationLocation(loc);
  };

  useEffect(() => {
    refreshShell();
    return subscribeStateChange(() => {
      refreshShell();
    });
  }, []);

  // Automatic silent GitHub update check whenever FSAssist is opened
  useEffect(() => {
    let active = true;
    checkGithubUpdate()
      .then((res) => {
        if (!active) return;
        setUpdateInfo(res);
        if (res.update_available) {
          setUpdateModalOpen(true);
        }
      })
      .catch(() => {
        // Silent when offline on startup
      });
    return () => {
      active = false;
    };
  }, []);

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    try {
      const res = await checkGithubUpdate();
      setUpdateInfo(res);
      if (res.update_available) {
        setUpdateModalOpen(true);
      } else {
        pushToast(
          "info",
          `FSAssist v${res.current_version} is already up to date.`
        );
      }
    } catch (err) {
      pushToast(
        "error",
        (err as Error).message ||
          "Could not reach GitHub update server. Check your internet connection."
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleLogout = async () => {
    const next = await logoutAdmin();
    setAuthStatus(next);
    pushToast("info", "Signed out of Station Admin session.");
  };

  if (!authStatus) {
    return <div className="h-screen bg-bg" />;
  }

  return (
    <>
      {!authStatus.is_authenticated || pendingRecoveryKey ? (
        <AuthGate
          authStatus={authStatus}
          stationLocation={stationLocation}
          pendingRecoveryKey={pendingRecoveryKey}
          onClearPendingRecoveryKey={() => setPendingRecoveryKey(null)}
          onAuthChanged={(status, newRecoveryKey) => {
            setAuthStatus(status);
            if (newRecoveryKey) {
              setPendingRecoveryKey(newRecoveryKey);
            }
          }}
          onManualUpdateCheck={handleManualUpdateCheck}
          checkingUpdate={checkingUpdate}
          updateAvailableVersion={
            updateInfo?.update_available ? updateInfo.latest_version : null
          }
        />
      ) : (
        <Layout
          authStatus={authStatus}
          onLogout={handleLogout}
          onManualUpdateCheck={handleManualUpdateCheck}
          checkingUpdate={checkingUpdate}
          updateAvailableVersion={
            updateInfo?.update_available ? updateInfo.latest_version : null
          }
        >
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
            <Route
              path="/settings"
              element={
                <SettingsPage
                  onManualUpdateCheck={handleManualUpdateCheck}
                  checkingUpdate={checkingUpdate}
                  updateInfo={updateInfo}
                />
              }
            />
          </Routes>
        </Layout>
      )}

      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        updateInfo={updateInfo}
      />
    </>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <HashRouter>
          <AppShell />
        </HashRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
