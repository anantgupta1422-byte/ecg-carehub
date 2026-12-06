// AI Analytics dashboard — shared by patients (own data, live assistant) and doctors
// (assigned patient, read-only assistant transcript). Layout mirrors the customer mock.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Download,
  FileText,
  Heart,
  HeartPulse,
  Info,
  Lightbulb,
  Play,
  Send,
  ShieldCheck,
  Signal,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { apiGet } from "@/lib/api";
import { downloadRecordingCsv } from "@/lib/download";
import { apiErrorMessage } from "@/lib/errors";
import { useCopilotChat } from "@/hooks/useCopilotChat";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "@/lib/recharts";
import { ChatBubble } from "@/components/chat/ChatTranscript";
import RecordingViewDialog from "@/components/telemetry/RecordingViewDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AnalyticsRange, AnalyticsResponse, ChatMessage, Level, RecordingSummary } from "@/lib/types";

const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

const LEVEL_CHIP: Record<Level, string> = {
  good: "border-emerald-600/40 bg-emerald-500/10 text-ok",
  warn: "border-amber-600/40 bg-amber-500/10 text-warn",
  bad: "border-red-600/40 bg-red-500/10 text-err",
  info: "border-sky-600/40 bg-sky-500/10 text-lead",
};

function rhythmLabel(r: RecordingSummary | null | undefined): string {
  if (!r?.rhythm) return "—";
  return r.rhythm === "regular" ? "Regular" : r.rhythm === "irregular" ? "Irregular" : "Unclear";
}

function qualityPct(r: RecordingSummary): string {
  return r.quality_score !== null ? `${r.quality_score.toFixed(0)}%` : "—";
}

function qualityColor(score: number | null): string {
  if (score === null) return "text-muted-foreground";
  if (score >= 90) return "text-ok";
  if (score >= 70) return "text-lead";
  return "text-err";
}

function useClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function StatCard({
  icon,
  tile,
  label,
  children,
  testid,
}: {
  icon: React.ReactNode;
  tile: string;
  label: string;
  children: React.ReactNode;
  testid: string;
}) {
  return (
    <Card className="flex-row items-center gap-4 border-border bg-panel p-4" data-testid={testid}>
      <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${tile}`}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        {children}
      </div>
    </Card>
  );
}

function TrendChart({ data, rng }: { data: AnalyticsResponse["trend"]; rng: AnalyticsRange }) {
  const rows = data.map((p) => ({ label: p.label, hr: p.avg_bpm, quality: p.quality_score, n: p.count }));
  return (
    <div style={{ height: 270 }} data-testid="analytics-trend-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#14273D" strokeDasharray="2 6" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: "#8B949E", fontSize: 10, fontFamily: MONO }}
            stroke="#213248"
            interval={rng === "4w" ? 3 : 0}
            tickFormatter={(v: string) => (rng === "12m" ? v.split(" ")[0] : v)}
          />
          <YAxis domain={[0, 120]} ticks={[0, 30, 60, 90, 120]} tick={{ fill: "#8B949E", fontSize: 11, fontFamily: MONO }} stroke="#213248" />
          <Tooltip
            formatter={(value: number, name: string) => [name === "Heart rate (BPM)" ? `${value} BPM` : `${value}%`, name]}
            contentStyle={{
              background: "rgba(18, 29, 43, 0.96)",
              border: "1px solid #213248",
              borderRadius: 10,
              color: "#F0F6FC",
              fontFamily: MONO,
              fontSize: 12,
            }}
          />
          <Legend verticalAlign="top" align="right" iconType="circle" wrapperStyle={{ fontSize: 11, color: "#8B949E", paddingBottom: 8 }} />
          <Line type="monotone" dataKey="hr" name="Heart rate (BPM)" stroke="#38BDF8" strokeWidth={2} dot={{ r: 3, fill: "#38BDF8" }} connectNulls isAnimationActive={false} />
          <Line type="monotone" dataKey="quality" name="Signal quality (%)" stroke="#3FB950" strokeWidth={2} dot={{ r: 3, fill: "#3FB950" }} connectNulls isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function PatientAssistant() {
  const chat = useCopilotChat();
  const endRef = useRef<HTMLDivElement | null>(null);
  const shown = chat.messages.slice(-4);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat.messages.length, chat.streamText, chat.pendingUser]);

  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" data-testid="assistant-messages">
        {shown.length === 0 && !chat.pendingUser && !chat.streaming && (
          <div className="space-y-2 py-2">
            <p className="text-sm text-muted-foreground">Ask about your heart rate, rhythm, signal quality or trends.</p>
            {["How is my heart health over the past 12 months?", "Explain my latest reading"].map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => chat.send(s)}
                data-testid={`assistant-suggestion-${i}`}
                className="block w-full rounded-lg border border-border px-3 py-2 text-left text-xs text-foreground transition-colors hover:border-lead/60"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {shown.map((m) => (
          <ChatBubble key={m.id} role={m.role} content={m.content} />
        ))}
        {chat.pendingUser && <ChatBubble role="user" content={chat.pendingUser} />}
        {chat.streaming && <ChatBubble role="assistant" content={chat.streamText || "Reading your ECG history…"} streaming />}
        <div ref={endRef} />
      </div>
      <form
        className="mt-3 flex shrink-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void chat.send(chat.input);
        }}
        data-testid="assistant-form"
      >
        <input
          value={chat.input}
          onChange={(e) => chat.setInput(e.target.value)}
          placeholder="Ask anything about your ECG…"
          maxLength={2000}
          className="h-10 min-w-0 flex-1 rounded-full border border-border bg-background/60 px-4 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-lead"
          data-testid="assistant-input"
        />
        <Button type="submit" size="icon" className="h-10 w-10 shrink-0 rounded-full" disabled={chat.streaming || !chat.input.trim()} data-testid="assistant-send-button">
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </>
  );
}

function DoctorAssistant({ patientId }: { patientId: string }) {
  const q = useQuery({
    queryKey: ["doctor", "chat", patientId],
    queryFn: () => apiGet<ChatMessage[]>(`/chat/patients/${patientId}/messages`),
  });
  const shown = (q.data ?? []).slice(-4);
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" data-testid="assistant-readonly">
      <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Patient's recent questions · read-only</p>
      {q.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading conversation…</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">This patient hasn't chatted with the copilot yet.</p>
      ) : (
        shown.map((m) => <ChatBubble key={m.id} role={m.role} content={m.content} />)
      )}
    </div>
  );
}

interface AnalyticsDashboardProps {
  patientId: string;
  mode: "patient" | "doctor";
  historyHref: string;
  copilotHref: string;
}

export default function AnalyticsDashboard({ patientId, mode, historyHref, copilotHref }: AnalyticsDashboardProps) {
  const [rng, setRng] = useState<AnalyticsRange>("12m");
  const [viewId, setViewId] = useState<string | null>(null);
  const now = useClock();

  const q = useQuery({
    queryKey: ["analytics", patientId, rng],
    queryFn: () => apiGet<AnalyticsResponse>(`/analytics/patients/${patientId}?range=${rng}`),
    refetchInterval: 20_000,
    placeholderData: (prev) => prev,
  });

  if (q.isError) {
    return (
      <p className="py-10 text-center text-sm text-err" data-testid="analytics-error">
        Couldn't load analytics — {apiErrorMessage(q.error)}
      </p>
    );
  }
  if (!q.data) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4" data-testid="analytics-loading">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-secondary" />
        ))}
        <div className="h-80 animate-pulse rounded-xl bg-secondary lg:col-span-4" />
      </div>
    );
  }

  const d = q.data;
  const latest = d.latest;
  const hrParam = d.parameters.find((p) => p.name === "Heart rate (avg)");
  const qParam = d.parameters.find((p) => p.name === "Signal quality");
  const firstName = d.patient.full_name.split(" ")[0];
  const initials = d.patient.full_name.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");

  const download = async (id: string) => {
    try {
      await downloadRecordingCsv(id);
      toast.success("Recording downloaded as CSV");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Couldn't download this recording"));
    }
  };

  return (
    <div className="space-y-5" data-testid="analytics-dashboard">
      {/* Header */}
      <Card className="flex-row flex-wrap items-center gap-4 border-border bg-panel px-5 py-4" data-testid="analytics-header">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-lead/15 font-heading text-lg text-lead">{initials}</div>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{mode === "patient" ? "Welcome back," : "Patient analytics"}</p>
          <h1 className="font-heading text-2xl font-semibold text-foreground" data-testid="analytics-patient-name">
            {d.patient.full_name} {mode === "patient" && "👋"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {mode === "patient" ? `Take care of your heart, ${firstName} — it beats for you ` : "Rule-based summary of measured ECG values "}
            <Heart className="inline h-3 w-3 fill-err text-err" />
          </p>
        </div>
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-2" data-testid="analytics-device-status">
            <span className={`h-2.5 w-2.5 rounded-full ${d.device.connected ? "animate-ecg-pulse bg-ok" : d.device.last_seen ? "bg-warn" : "bg-sim"}`} />
            <div>
              <p className="text-sm text-foreground">{d.device.connected ? "Device connected" : d.device.last_seen ? "Device offline" : "No device yet"}</p>
              <p className="font-mono text-[11px] text-muted-foreground">{d.device.label}</p>
            </div>
          </div>
          <div className="hidden h-10 w-px bg-border sm:block" />
          <div className="hidden items-center gap-2 sm:flex">
            <CalendarDays className="h-5 w-5 text-muted-foreground" />
            <div>
              <p className="text-sm text-foreground">{format(now, "EEE, d MMM yyyy")}</p>
              <p className="font-mono text-[11px] text-muted-foreground">{format(now, "hh:mm a")}</p>
            </div>
          </div>
        </div>
      </Card>

      {/* Stat cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard testid="stat-heart-rate" label="Heart rate" tile="bg-red-500/15" icon={<Heart className="h-7 w-7 fill-err text-err" />}>
          <div className="flex items-baseline gap-2">
            <span className="font-heading text-3xl font-semibold text-foreground">{latest ? latest.avg_bpm.toFixed(0) : "--"}</span>
            <span className="text-xs text-muted-foreground">BPM</span>
            {hrParam && <Badge variant="outline" className={`ml-1 ${LEVEL_CHIP[hrParam.level]}`}>{hrParam.status}</Badge>}
          </div>
          {latest && (
            <p className="font-mono text-[11px] text-muted-foreground">
              Min: {latest.min_bpm.toFixed(0)} | Max: {latest.max_bpm.toFixed(0)}
            </p>
          )}
        </StatCard>
        <StatCard testid="stat-rhythm" label="Heart rhythm" tile="bg-sky-500/15" icon={<Activity className="h-7 w-7 text-lead" />}>
          <div className="flex items-center gap-2">
            <span className="font-heading text-2xl font-semibold text-foreground">{rhythmLabel(latest)}</span>
            {latest?.rhythm === "regular" && <CheckCircle2 className="h-5 w-5 text-ok" />}
            {latest?.rhythm === "irregular" && <AlertTriangle className="h-5 w-5 text-warn" />}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {latest?.rhythm === "undetermined" ? "Signal too noisy to judge" : "From beat-to-beat spacing"}
          </p>
        </StatCard>
        <StatCard testid="stat-signal-quality" label="Signal quality" tile="bg-emerald-500/15" icon={<Signal className="h-7 w-7 text-ok" />}>
          <span className={`font-heading text-3xl font-semibold ${qualityColor(latest?.quality_score ?? null)}`}>
            {latest ? qualityPct(latest) : "--"}
          </span>
          {qParam && <Badge variant="outline" className={`ml-2 ${LEVEL_CHIP[qParam.level]}`}>{qParam.status}</Badge>}
        </StatCard>
        <StatCard testid="stat-total-records" label="Total records" tile="bg-violet-500/15" icon={<FileText className="h-7 w-7 text-violet-300" />}>
          <div className="flex items-end justify-between">
            <span className="font-heading text-3xl font-semibold text-foreground">{d.total_records}</span>
            <Link to={historyHref} className="flex items-center gap-1 text-xs text-lead hover:underline" data-testid="stat-view-all-link">
              View all <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </StatCard>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: history & analysis, recent, insights */}
        <div className="space-y-5 xl:col-span-9">
          <Card className="border-border bg-panel p-5" data-testid="analytics-history-card">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 font-heading text-lg font-semibold text-foreground">
                <BarChart3 className="h-5 w-5 text-lead" /> ECG History & Analysis
              </h2>
              <div className="flex gap-2" data-testid="analytics-range-toggle">
                {(["4w", "12m"] as AnalyticsRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRng(r)}
                    data-testid={`analytics-range-${r}`}
                    className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm transition-colors ${
                      rng === r ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    {r === "4w" ? "Last 4 Weeks" : "Last 12 Months"}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="rounded-xl border border-border bg-monitor p-4 lg:col-span-7">
                <p className="mb-1 font-heading text-sm font-medium text-foreground">
                  {rng === "12m" ? "12 Months" : "4 Weeks"} ECG Trend
                  <span className="ml-2 font-mono text-[11px] text-muted-foreground">({d.period_records} recordings)</span>
                </p>
                <TrendChart data={d.trend} rng={rng} />
              </div>
              <div className="rounded-xl border border-border bg-monitor p-4 lg:col-span-5" data-testid="analytics-parameters">
                <p className="mb-3 flex items-center gap-2 font-heading text-sm font-medium text-foreground">
                  <HeartPulse className="h-4 w-4 text-lead" /> ECG Parameters — latest recording
                </p>
                {d.parameters.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recordings yet.</p>
                ) : (
                  <div className="divide-y divide-border">
                    {d.parameters.map((p) => (
                      <div key={p.name} className="flex items-center justify-between gap-2 py-2" data-testid={`param-${p.name.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                        <span className="text-sm text-muted-foreground">{p.name}</span>
                        <span className="flex items-center gap-2">
                          <span className="font-mono text-sm text-foreground">{p.value}</span>
                          <Badge variant="outline" className={`px-1.5 py-0 text-[10px] ${LEVEL_CHIP[p.level]}`}>{p.status}</Badge>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-2 text-[10px] text-muted-foreground">Measured values only — single-lead screening, not a diagnosis.</p>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="border-border bg-panel p-5 lg:col-span-7" data-testid="analytics-recent-card">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-heading text-base font-semibold text-foreground">Recent Recordings</h3>
                <Link to={historyHref} className="flex items-center gap-1 text-xs text-lead hover:underline" data-testid="recent-view-all-link">
                  View all <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="pb-2 font-normal">Date & time</th>
                    <th className="pb-2 font-normal">BPM</th>
                    <th className="pb-2 font-normal">Rhythm</th>
                    <th className="pb-2 font-normal">Quality</th>
                    <th className="pb-2 text-right font-normal">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {d.recent.map((r) => (
                    <tr key={r.id} className="border-t border-border" data-testid={`recent-row-${r.id}`}>
                      <td className="py-2">
                        <span className="flex items-center gap-2">
                          <span className={`h-2 w-2 rounded-full ${r.source === "device" ? "bg-hw" : "bg-sim"}`} title={r.source === "device" ? "Hardware" : "Simulated"} />
                          <span className="font-mono text-xs text-foreground">{format(new Date(r.recorded_at), "d MMM yyyy · hh:mm a")}</span>
                        </span>
                      </td>
                      <td className="py-2 font-mono text-foreground">{r.avg_bpm.toFixed(0)}</td>
                      <td className="py-2 text-foreground">{rhythmLabel(r)}</td>
                      <td className={`py-2 font-mono ${qualityColor(r.quality_score)}`}>{qualityPct(r)}</td>
                      <td className="py-2">
                        <span className="flex justify-end gap-1">
                          <Button size="icon-xs" variant="ghost" title="View waveform" onClick={() => setViewId(r.id)} data-testid={`recent-play-${r.id}`}>
                            <Play className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon-xs" variant="ghost" title="Download CSV" onClick={() => void download(r.id)} data-testid={`recent-download-${r.id}`}>
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {d.recent.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No recordings yet.</p>}
              <p className="mt-2 flex gap-3 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-hw" /> Hardware</span>
                <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sim" /> Simulated</span>
              </p>
            </Card>

            <Card className="border-border bg-panel p-5 lg:col-span-5" data-testid="analytics-insights-card">
              <h3 className="mb-3 flex items-center gap-2 font-heading text-base font-semibold text-foreground">
                <Lightbulb className="h-5 w-5 text-warn" /> Key Insights
              </h3>
              <ul className="space-y-2.5">
                {d.insights.map((i) => (
                  <li key={i.text} className="flex gap-2 text-sm text-foreground/90" data-testid="analytics-insight">
                    {i.level === "good" ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
                    ) : i.level === "warn" ? (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                    ) : (
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-lead" />
                    )}
                    {i.text}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>

        {/* Right: assistant + overall */}
        <div className="flex flex-col gap-5 xl:col-span-3">
          <Card className="flex h-[560px] flex-col border-border bg-panel p-4" data-testid="analytics-assistant-card">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-heading text-base font-semibold text-foreground">
                <Sparkles className="h-5 w-5 text-ecg" /> AI Health Assistant
              </h3>
              <Badge variant="outline" className="border-border text-[10px] text-muted-foreground" data-testid="assistant-powered-by">
                Powered by Claude
              </Badge>
            </div>
            {mode === "patient" ? <PatientAssistant /> : <DoctorAssistant patientId={patientId} />}
            <Link to={copilotHref} className="mt-3 text-center text-xs text-lead hover:underline" data-testid="assistant-open-copilot-link">
              Open full AI Cardiac Copilot →
            </Link>
          </Card>

          <Card
            className={`flex-row items-center gap-3 p-4 ${
              d.overall.status === "normal"
                ? "border-emerald-600/50 bg-emerald-500/10"
                : d.overall.status === "attention"
                  ? "border-amber-600/50 bg-amber-500/10"
                  : "border-border bg-panel"
            }`}
            data-testid="analytics-overall-banner"
          >
            {d.overall.status === "normal" ? (
              <ShieldCheck className="h-9 w-9 shrink-0 text-ok" />
            ) : (
              <AlertTriangle className={`h-9 w-9 shrink-0 ${d.overall.status === "attention" ? "text-warn" : "text-muted-foreground"}`} />
            )}
            <div>
              <p className={`font-heading text-sm font-semibold ${d.overall.status === "normal" ? "text-ok" : d.overall.status === "attention" ? "text-warn" : "text-foreground"}`}>
                {d.overall.title}
              </p>
              <p className="text-xs text-muted-foreground">{d.overall.text}</p>
            </div>
          </Card>
        </div>
      </div>

      <RecordingViewDialog id={viewId} onClose={() => setViewId(null)} />
    </div>
  );
}

