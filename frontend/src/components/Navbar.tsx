// Top navigation — brand, role-aware links, Phase-2 placeholders, session controls.
import { Link, NavLink, useNavigate } from "react-router-dom";
import { BarChart3, HeartPulse, LogOut, Sparkles, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { endSession, useMe } from "@/lib/session";

const PATIENT_LINKS = [
  { to: "/patient", label: "My monitor", icon: HeartPulse, testid: "nav-patient-monitor" },
  { to: "/copilot", label: "AI Cardiac Copilot", icon: Sparkles, testid: "nav-copilot" },
  { to: "/analytics", label: "AI Analytics", icon: BarChart3, testid: "nav-analytics" },
];
const DOCTOR_LINKS = [{ to: "/doctor", label: "My patients", icon: Users, testid: "nav-doctor-console" }];

export default function Navbar() {
  const { data: me } = useMe();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await endSession();
    navigate("/", { replace: true });
  };
  const links = me?.role === "doctor" ? DOCTOR_LINKS : PATIENT_LINKS;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-panel/80 backdrop-blur">
      <div className="flex h-14 items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="flex shrink-0 items-center gap-2" data-testid="nav-brand">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ecg/10">
            <HeartPulse className="h-5 w-5 text-ecg" />
          </span>
          <span className="hidden font-heading text-base font-semibold tracking-tight text-foreground sm:inline">ECG Care Hub</span>
        </Link>

        <nav className="ml-2 flex min-w-0 items-center gap-1 overflow-x-auto">
          {links.map(({ to, label, icon: Icon, testid }) => (
            <NavLink
              key={to}
              to={to}
              data-testid={testid}
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                  isActive ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                }`
              }
            >
              <Icon className="h-4 w-4 text-ecg" />
              <span className="hidden lg:inline">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {me && (
            <>
              <div className="hidden text-right sm:block">
                <div className="font-mono text-xs text-foreground" data-testid="nav-user-email">
                  {me.email}
                </div>
                <Badge variant="outline" className="mt-0.5 px-1.5 py-0 text-[10px] capitalize text-lead border-sky-600/40">
                  {me.role}
                </Badge>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={handleLogout}
                data-testid="nav-logout-button"
                className="gap-1.5"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
