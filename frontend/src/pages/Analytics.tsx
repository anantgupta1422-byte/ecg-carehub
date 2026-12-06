// Patient → AI Analytics dashboard for their own records.
import AnalyticsDashboard from "@/components/analytics/AnalyticsDashboard";
import { useMe } from "@/lib/session";

export default function Analytics() {
  const { data: me } = useMe();
  if (!me) return null;
  return <AnalyticsDashboard patientId={me.id} mode="patient" historyHref="/patient" copilotHref="/copilot" />;
}
