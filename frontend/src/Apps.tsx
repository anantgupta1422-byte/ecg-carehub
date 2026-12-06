import { Navigate, Route, Routes } from "react-router-dom";
import type { ReactNode } from "react";
import { HeartPulse } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import AppShell from "@/components/AppShell";
import Auth from "@/pages/Auth";
import PatientDashboard from "@/pages/PatientDashboard";
import DoctorDashboard from "@/pages/DoctorDashboard";
import Copilot from "@/pages/Copilot";
import Analytics from "@/pages/Analytics";
import DoctorPatient from "@/pages/DoctorPatient";
import { homeFor, useMe } from "@/lib/session";
import type { Role } from "@/lib/types";

// Role gate: unauthenticated → "/", wrong role → its own home.
function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { data: me, isLoading } = useMe();
  if (isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background text-muted-foreground">
        <HeartPulse className="mr-2 h-5 w-5 animate-pulse text-ecg" />
        <span className="font-mono text-sm" data-testid="route-loading">
          Loading…
        </span>
      </div>
    );
  }
  if (!me) return <Navigate to="/" replace />;
  if (me.role !== role) return <Navigate to={homeFor(me.role)} replace />;
  return <>{children}</>;
}

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Auth />} />
        <Route
          path="/patient"
          element={
            <RequireRole role="patient">
              <AppShell>
                <PatientDashboard />
              </AppShell>
            </RequireRole>
          }
        />
        <Route
          path="/copilot"
          element={
            <RequireRole role="patient">
              <AppShell>
                <Copilot />
              </AppShell>
            </RequireRole>
          }
        />
        <Route
          path="/analytics"
          element={
            <RequireRole role="patient">
              <AppShell>
                <Analytics />
              </AppShell>
            </RequireRole>
          }
        />
        <Route
          path="/doctor/patients/:patientId/:section?"
          element={
            <RequireRole role="doctor">
              <AppShell>
                <DoctorPatient />
              </AppShell>
            </RequireRole>
          }
        />
        <Route
          path="/doctor"
          element={
            <RequireRole role="doctor">
              <AppShell>
                <DoctorDashboard />
              </AppShell>
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster position="bottom-right" />
    </>
  );
}
