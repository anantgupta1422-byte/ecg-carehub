// Doctor → one patient: the same three sections the patient has —
// My monitor (telemetry + history), AI Cardiac Copilot (read-only), AI Analytics.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, Navigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ArrowLeft, BarChart3, HeartPulse, Sparkles } from "lucide-react";

import { apiGet } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { bpm, formatDateTime, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import { Bar, BarChart, Cell, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "@/lib/recharts";
import AnalyticsDashboard from "@/components/analytics/AnalyticsDashboard";
import ChatTranscript from "@/components/chat/ChatTranscript";
import CompareDialog from "@/components/telemetry/CompareDialog";
import RecordingsTable from "@/components/telemetry/RecordingsTable";
import WaveformChart from "@/components/telemetry/WaveformChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChatMessage, DoctorPatientDetail, EcgQuality, RecordingDetail, RecordingSummary } from "@/lib/types";

const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";
const TOOLTIP_STYLE = {
  background: "rgba(18, 29, 43, 0.94)",
  border: "1px solid #213248",
  borderRadius: 8,
  color: "#F0F6FC",
  fontFamily: MONO,
  fontSize: 12,
};
const QUALITY_FILL: Record<EcgQuality, string> = { excellent: "#3FB950", good: "#38BDF8", artifact_noise: "#D29922" };
const SECTIONS = ["monitor", "copilot", "analytics"] as const;
type Section = (typeof SECTIONS)[number];

function BpmTrendChart({ recordings }: { recordings: RecordingSummary[] }) {
  const data = useMemo(
    () =>
      [...recordings].reverse().map((r) => ({
        when: format(new Date(r.recorded_at), "d MMM"),
        avg: r.avg_bpm,
        min: r.min_bpm,
        max: r.max_bpm,
      })),
    [recordings],
  );
  return (
    <div style={{ height: 260 }} data-testid="bpm-trend-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <ReferenceArea y1={60} y2={100} fill="rgba(16,185,132,0.08)" stroke="none" />
          <ReferenceLine y={100} stroke="#D29922" strokeDasharray="4 4" />
          <ReferenceLine y={60} stroke="#D29922" strokeDasharray="4 4" />
          <XAxis dataKey="when" tick={{ fill: "#64748B", fontSize: 11, fontFamily: MONO }} stroke="#213248" />
          <YAxis domain={[40, 140]} tick={{ fill: "#64748B", fontSize: 11, fontFamily: MONO }} stroke="#213248" width={40} />
          <Tooltip formatter={(value: number, name: string) => [`${value.toFixed(1)} bpm`, name]} contentStyle={TOOLTIP_STYLE} />
          <Line type="monotone" dataKey="avg" name="Avg BPM" stroke="#00F2FE" strokeWidth={2} dot={{ r: 3, fill: "#00F2FE" }} isAnimationActive={false} />
          <Line type="monotone" dataKey="min" name="Min" stroke="#38BDF8" strokeWidth={1} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="max" name="Max" stroke="#D29922" strokeWidth={1} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function QualityDistribution({ recordings }: { recordings: RecordingSummary[] }) {
  const data = useMemo(
    () =>
      (["excellent", "good", "artifact_noise"] as EcgQuality[]).map((q) => ({
        quality: QUALITY_BADGE[q].label,
        count: recordings.filter((r) => r.quality === q).length,
        fill: QUALITY_FILL[q],
      })),
    [recordings],
  );
  return (
    <div style={{ height: 260 }} data-testid="quality-distribution-chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <XAxis dataKey="quality" tick={{ fill: "#64748B", fontSize: 10, fontFamily: MONO }} stroke="#213248" interval={0} />
          <YAxis allowDecimals={false} tick={{ fill: "#64748B", fontSize: 11, fontFamily: MONO }} stroke="#213248" width={32} />
          <Tooltip cursor={{ fill: "rgba(56,189,248,0.08)" }} formatter={(value: number) => [`${value} recordings`, "Count"]} contentStyle={TOOLTIP_STYLE} />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {data.map((d) => (
              <Cell key={d.quality} fill={d.fill} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function MonitorSection({ detail }: { detail: DoctorPatientDetail }) {
  const recordings = detail.recordings;
  const latest = recordings[0] ?? null;
  const [viewId, setViewId] = useState<string | null>(null);
  const [compareOtherId, setCompareOtherId] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  const latestQ = useQuery({
    queryKey: ["recordings", "detail", latest?.id],
    queryFn: () => apiGet<RecordingDetail>("/recordings/" + latest?.id),
    enabled: !!latest,
  });
  const viewQ = useQuery({
    queryKey: ["recordings", "detail", viewId],
    queryFn: () => apiGet<RecordingDetail>("/recordings/" + viewId),
    enabled: !!viewId,
  });
  const l = latestQ.data;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <Card className="border-border bg-monitor lg:col-span-12" data-testid="patient-detail-panel">
        <CardHeader>
          <CardTitle className="font-heading text-lg">Current ECG — most recent recording</CardTitle>
          <CardDescription>Auto-refreshes every 10 s (patient sessions + device ingest)</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {l ? (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-sm">
                <div className="flex items-baseline gap-2" data-testid="patient-latest-bpm">
                  <span className="text-4xl font-semibold tabular-nums text-ecg">{bpm(l.avg_bpm)}</span>
                  <span className="text-xs text-muted-foreground">avg bpm</span>
                </div>
                <span className="text-muted-foreground">
                  Range <span className="text-foreground">{l.min_bpm.toFixed(0)}–{l.max_bpm.toFixed(0)}</span> bpm
                </span>
                <Badge variant="outline" className={QUALITY_BADGE[l.quality].className}>{QUALITY_BADGE[l.quality].label}</Badge>
                <Badge variant="outline" className={SOURCE_BADGE[l.source].className}>{SOURCE_BADGE[l.source].label}</Badge>
                <span className="text-xs text-muted-foreground">{formatDateTime(l.recorded_at)}</span>
              </div>
              <WaveformChart waveform={l.waveform} height={200} testId="patient-latest-waveform" />
            </>
          ) : latest ? (
            <div className="h-48 animate-pulse rounded-lg bg-secondary/60" />
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground" data-testid="patient-no-recordings">
              No recordings for this patient yet.
            </p>
          )}
        </CardContent>
      </Card>

      {recordings.length > 0 && (
        <>
          <Card className="border-border bg-panel lg:col-span-6" data-testid="trend-card">
            <CardHeader>
              <CardTitle className="font-heading text-base">BPM trend across recordings</CardTitle>
              <CardDescription>Shaded band = normal 60–100 bpm. Oldest → newest.</CardDescription>
            </CardHeader>
            <CardContent>
              <BpmTrendChart recordings={recordings} />
            </CardContent>
          </Card>
          <Card className="border-border bg-panel lg:col-span-6" data-testid="quality-card">
            <CardHeader>
              <CardTitle className="font-heading text-base">Signal-quality distribution</CardTitle>
              <CardDescription>How clean this patient's recordings have been</CardDescription>
            </CardHeader>
            <CardContent>
              <QualityDistribution recordings={recordings} />
            </CardContent>
          </Card>
        </>
      )}

      <Card className="border-border bg-panel lg:col-span-12" data-testid="patient-history-card">
        <CardHeader>
          <CardTitle className="font-heading text-lg">Recording archive</CardTitle>
          <CardDescription>{recordings.length} recordings — View for the full waveform, Compare to overlay against the latest.</CardDescription>
        </CardHeader>
        <CardContent>
          <RecordingsTable
            recordings={recordings}
            latestId={latest?.id ?? null}
            viewId={viewId}
            onView={(id) => setViewId((cur) => (cur === id ? null : id))}
            onCompare={(id) => {
              setCompareOtherId(id);
              setCompareOpen(true);
            }}
          />
          {viewId && viewQ.data && (
            <div className="mt-6 rounded-lg border border-border p-4" data-testid="doctor-recording-detail">
              <div className="mb-2 flex items-center justify-between">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Recording — {formatDateTime(viewQ.data.recorded_at)}</p>
                <Button variant="ghost" size="sm" onClick={() => setViewId(null)} data-testid="doctor-detail-close-button">
                  Close
                </Button>
              </div>
              <WaveformChart waveform={viewQ.data.waveform} height={200} testId="doctor-recording-waveform" />
            </div>
          )}
        </CardContent>
      </Card>
      <CompareDialog open={compareOpen} onOpenChange={setCompareOpen} baseId={latest?.id ?? null} otherId={compareOtherId} />
    </div>
  );
}

function CopilotSection({ patientId, name }: { patientId: string; name: string }) {
  const q = useQuery({
    queryKey: ["doctor", "chat", patientId],
    queryFn: () => apiGet<ChatMessage[]>(`/chat/patients/${patientId}/messages`),
    refetchInterval: 15_000,
  });
  return (
    <Card className="border-border bg-panel" data-testid="doctor-chat-card">
      <CardHeader>
        <CardTitle className="font-heading text-lg">AI Cardiac Copilot — conversation (read-only)</CardTitle>
        <CardDescription>What {name} has asked the copilot about their ECG, for clinical context.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="max-h-[65vh] overflow-y-auto pr-1">
          {q.isError ? (
            <p className="text-sm text-err">Couldn't load the conversation — {apiErrorMessage(q.error)}</p>
          ) : q.isLoading ? (
            <p className="py-6 text-center font-mono text-sm text-muted-foreground" data-testid="doctor-chat-loading">
              Loading conversation…
            </p>
          ) : (
            <ChatTranscript messages={q.data ?? []} emptyText="This patient hasn't chatted with the copilot yet." />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function DoctorPatient() {
  const { patientId = "", section = "monitor" } = useParams();
  const detailQ = useQuery({
    queryKey: ["doctor", "patient", patientId],
    queryFn: () => apiGet<DoctorPatientDetail>("/doctor/patients/" + patientId),
    enabled: !!patientId,
    refetchInterval: 10_000,
  });

  if (!SECTIONS.includes(section as Section)) return <Navigate to={`/doctor/patients/${patientId}/monitor`} replace />;
  const base = `/doctor/patients/${patientId}`;
  const tabs: { key: Section; label: string; icon: React.ReactNode }[] = [
    { key: "monitor", label: "My monitor", icon: <HeartPulse className="h-4 w-4" /> },
    { key: "copilot", label: "AI Cardiac Copilot", icon: <Sparkles className="h-4 w-4" /> },
    { key: "analytics", label: "AI Analytics", icon: <BarChart3 className="h-4 w-4" /> },
  ];
  const d = detailQ.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to="/doctor" className="flex items-center gap-1 text-xs text-lead hover:underline" data-testid="back-to-patients-link">
            <ArrowLeft className="h-3.5 w-3.5" /> All patients
          </Link>
          <h1 className="mt-1 font-heading text-3xl font-semibold text-foreground" data-testid="doctor-patient-name">
            {d?.patient.full_name ?? "Patient"}
          </h1>
          {d && <p className="font-mono text-xs text-muted-foreground">{d.patient.email} · {d.recordings.length} recordings</p>}
        </div>
        <nav className="flex gap-1 rounded-xl border border-border bg-panel p-1" data-testid="doctor-patient-tabs">
          {tabs.map((t) => (
            <NavLink
              key={t.key}
              to={`${base}/${t.key}`}
              data-testid={`doctor-tab-${t.key}`}
              className={({ isActive }) =>
                `flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  isActive ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`
              }
            >
              {t.icon}
              {t.label}
            </NavLink>
          ))}
        </nav>
      </div>

      {detailQ.isError ? (
        <p className="text-sm text-err" data-testid="doctor-patient-error">
          Couldn't open this patient — {apiErrorMessage(detailQ.error)}
        </p>
      ) : !d ? (
        <div className="h-64 animate-pulse rounded-xl bg-secondary" />
      ) : section === "monitor" ? (
        <MonitorSection detail={d} />
      ) : section === "copilot" ? (
        <CopilotSection patientId={patientId} name={d.patient.full_name} />
      ) : (
        <AnalyticsDashboard patientId={patientId} mode="doctor" historyHref={`${base}/monitor`} copilotHref={`${base}/copilot`} />
      )}
    </div>
  );
}
