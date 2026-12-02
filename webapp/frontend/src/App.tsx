import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Route, BrowserRouter as Router, Routes } from "react-router-dom";
import { API_BASE } from "./api/config";
import Layout from "./Layout";
import Login from "./pages/login";

const ApiDocs = lazy(() => import("./pages/api-docs"));
const Dashboard = lazy(() => import("./pages/dashboard"));
const Help = lazy(() => import("./pages/help"));
const Logs = lazy(() => import("./pages/logs"));
const Settings = lazy(() => import("./pages/settings"));
const Tools = lazy(() => import("./pages/tools"));
const VirtualBox = lazy(() => import("./pages/virtualbox"));
const VmConsole = lazy(() => import("./pages/vm-console"));

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-64 text-sm text-muted-foreground">
      Loading...
    </div>
  );
}

function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [clientIp, setClientIp] = useState<string | undefined>(undefined);

  const checkAuth = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/status`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setAuthenticated(Boolean(data.authenticated));
        setClientIp(data.client_ip);
      } else {
        // Fail-closed: never grant access when auth status check fails
        setAuthenticated(false);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  if (!authChecked) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-background text-foreground">
        <PageLoader />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <Login clientIp={clientIp} onSuccess={() => setAuthenticated(true)} />
    );
  }

  return (
    <Router>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route
            path="/"
            element={<Layout onLogout={() => setAuthenticated(false)} />}
          >
            <Route index element={<Dashboard />} />
            <Route path="virtualbox" element={<VirtualBox />} />
            <Route path="tools" element={<Tools />} />
            <Route path="api-docs" element={<ApiDocs />} />
            <Route path="logs" element={<Logs />} />
            <Route path="help" element={<Help />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route path="/vm/:name/console" element={<VmConsole />} />
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
