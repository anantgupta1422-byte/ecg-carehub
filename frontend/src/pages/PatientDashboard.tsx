// Patient dashboard — dense clinical grid: live oscilloscope + session recorder,
// full recording history, single-recording viewer and latest-vs-previous comparison.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Copy, Play, Radio, Save, Send, Sparkles, Square, Usb } from "lucide-react";
import { toast } from "sonner";

import { apiGet, apiPost } from "@/lib/api";
import { bpm, formatDateTime, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import { apiErrorMessage } from "@/lib/errors";
import { useMe } from "@/lib/session";
import { RECORD_SECONDS, useEcgSession } from "@/hooks/useEcgSession";
import type { MonitorStatus, RecordingCapture } from "@/hooks/useEcgSession";
import EcgOscilloscope from "@/components/telemetry/EcgOscilloscope";
import CompareDialog from "@/components/telemetry/CompareDialog";
import RecordingsTable from "@/components/telemetry/RecordingsTable";
import WaveformChart from "@/components/telemetry/WaveformChart";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeviceSetupInfo, RecordingDetail, RecordingSaveResult, RecordingSummary } from "@/lib/types";

const STATUS_CHIP: Record<MonitorStatus, { label: string; className: string }> = {
  idle: { label: "STANDBY", className: "text-muted-foreground border-border" },
  live: { label: "LIVE", className: "text-ok border-emerald-600/40" },
  recording: { label: "RECORDING", className: "text-err border-red-600/40" },
};

function CountdownRing({ progress, secondsLeft }: { progress: number; secondsLeft: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-28 w-28 shrink-0" data-testid="record-countdown">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#213248" strokeWidth="6" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="#00F2FE"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - progress)}
          style={{ transition: "stroke-dashoffset 0.25s linear" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-xl tabular-nums text-foreground">{secondsLeft.toFixed(0)}s</span>
        <span className="font-mono text-[10px] uppercase tracking-widest text-err">REC</span>
      </div>
    </div>
  );
}

export default function PatientDashboard() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const pendingIdRef = useRef<string | null>(null);
  const [saveNote, setSaveNote] = useState("");

  // Device mode: listen for ESP32 + AD8232 packets and surface the FINAL ECG.
  const [deviceMode, setDeviceMode] = useState(false);
  const [deviceRec, setDeviceRec] = useState<RecordingSummary | null>(null);
  const knownIdsRef = useRef<Set<string> | null>(null);

  const [viewId, setViewId] = useState<string | null>(null);
  const [compareOtherId, setCompareOtherId] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);

  const historyQ = useQuery({
    queryKey: ["recordings", "mine"],
    queryFn: () => apiGet<RecordingSummary[]>("/recordings/mine"),
    refetchInterval: deviceMode ? 2_000 : 20_000, // fast poll while listening for the device
  });
  const recordings = historyQ.data ?? [];
  const latest = recordings[0] ?? null;

  // --- ESP32 + AD8232 connect flow ---
  const setupQ = useQuery({
    queryKey: ["device", "setup"],
    queryFn: () => apiGet<DeviceSetupInfo>("/device/setup-info"),
    enabled: deviceMode,
  });

  const deviceDetailQ = useQuery({
    queryKey: ["recordings", "detail", deviceRec?.id],
    queryFn: () => apiGet<RecordingDetail>("/recordings/" + deviceRec?.id),
    enabled: !!deviceRec,
  });

  const testPacketMut = useMutation({
    mutationFn: () => apiPost<RecordingSummary>("/device/test-packet", {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recordings"] });
      toast.info("Demo packet pushed through the hardware pipeline — waiting for it to land…");
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  // Packets with ids unknown at connect time become the FINAL ECG (list is newest-first).
  useEffect(() => {
    if (!deviceMode || !knownIdsRef.current) return;
    const incoming = recordings.filter(
      (r) => r.source === "device" && !knownIdsRef.current!.has(r.id),
    );
    if (incoming.length > 0) {
      knownIdsRef.current = new Set([...knownIdsRef.current, ...incoming.map((r) => r.id)]);
      setDeviceRec(incoming[0]);
      toast.success("Device ECG received — ESP32 + AD8232 packet saved to your history");
    }
  }, [deviceMode, recordings]);

  const connectDevice = () => {
    knownIdsRef.current = new Set(recordings.filter((r) => r.source === "device").map((r) => r.id));
    setDeviceRec(null);
    setDeviceMode(true);
  };

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied to clipboard`);
    } catch {
      toast.error("Couldn't copy automatically — select the value manually");
    }
  };

  const saveMut = useMutation({
    mutationFn: (cap: RecordingCapture) =>
      apiPost<RecordingSaveResult>("/recordings/capture", {
        client_recording_id: pendingIdRef.current ?? crypto.randomUUID(),
        duration_seconds: cap.durationSeconds,
        avg_bpm: cap.avgBpm,
        min_bpm: cap.minBpm,
        max_bpm: cap.maxBpm,
        quality: cap.quality,
        waveform: cap.waveform,
        recorded_at: new Date().toISOString(),
      }),
    onSuccess: (res) => {
      pendingIdRef.current = null;
      setSaveNote(
        res.duplicate
          ? "Already saved — duplicate skipped."
          : `Saved · avg ${res.recording.avg_bpm.toFixed(1)} bpm`,
      );
      session.clearCapture();
      qc.invalidateQueries({ queryKey: ["recordings"] });
      qc.invalidateQueries({ queryKey: ["doctor"] });
      if (res.duplicate) toast.info("This recording was already saved — no duplicate created.");
      else toast.success("ECG session saved to your history.");
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  // The hook fires onCaptureComplete exactly once per finished capture (user-action chain).
  const session = useEcgSession({
    onCaptureComplete: (cap) => saveMut.mutate(cap),
  });

  const viewQ = useQuery({
    queryKey: ["recordings", "detail", viewId],
    queryFn: () => apiGet<RecordingDetail>(`/recordings/${viewId}`),
    enabled: !!viewId,
  });

  const beginRecording = () => {
    pendingIdRef.current = crypto.randomUUID(); // set at capture START → refresh/retry-safe
    setSaveNote("");
    session.startRecording();
  };

  const viewData = viewQ.data;
  const persistedCapture = saveMut.data?.recording ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-lead">Patient monitor</p>
          <h1 className="mt-1 font-heading text-3xl font-semibold text-foreground">
            {me?.full_name ?? "Patient"}'s ECG
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Badge
            variant="outline"
            className={`gap-2 px-3 py-1.5 ${SOURCE_BADGE.simulated.className}`}
            data-testid="data-source-badge"
          >
            <span className="h-2 w-2 animate-sim-blink rounded-full bg-sim" />
            DATA SOURCE: SIMULATED — real ESP32+AD8232 hardware will post via the device ingest API
          </Badge>
          <Link to="/copilot" className={`${buttonVariants({ size: "lg" })} gap-2`} data-testid="open-copilot-button">
            <Sparkles className="h-4 w-4" />
            Ask AI Copilot about my ECG
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Live oscilloscope */}
        <Card className="border-border bg-monitor lg:col-span-8" data-testid="live-monitor-card">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle className="font-heading text-lg">Live ECG — Lead II (simulated)</CardTitle>
              <CardDescription className="font-mono text-xs">
                250 Hz · 10 mm/mV · 0.04 s minor / 0.20 s major grid
              </CardDescription>
            </div>
            <Badge variant="outline" className={`font-mono ${STATUS_CHIP[session.status].className}`} data-testid="monitor-status-badge">
              {STATUS_CHIP[session.status].label}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-baseline gap-2" data-testid="ecg-bpm-readout">
                <span className="font-mono text-5xl font-semibold tabular-nums text-ecg">
                  {session.bpm ? bpm(session.bpm) : "--"}
                </span>
                <span className="font-mono text-sm text-muted-foreground">bpm</span>
              </div>
              {session.quality && (
                <Badge variant="outline" className={QUALITY_BADGE[session.quality].className} data-testid="ecg-quality-badge">
                  {QUALITY_BADGE[session.quality].label}
                </Badge>
              )}
            </div>
            <EcgOscilloscope className="h-64 w-full" samplesRef={session.samplesRef} status={session.status} />
          </CardContent>
        </Card>

        {/* Session recorder */}
        <Card className="border-border bg-panel lg:col-span-4" data-testid="session-recorder-card">
          <CardHeader>
            <CardTitle className="font-heading text-lg">Session recorder</CardTitle>
            <CardDescription>Capture a {RECORD_SECONDS}-second ECG into your history</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {session.status === "recording" ? (
              <div className="flex items-center gap-4">
                <CountdownRing
                  progress={Math.min(1, session.recordElapsed / RECORD_SECONDS)}
                  secondsLeft={Math.max(0, RECORD_SECONDS - session.recordElapsed)}
                />
                <div className="space-y-1">
                  <p className="font-mono text-sm text-err">RECORDING…</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Stay still. The session saves automatically when the timer ends.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                {session.status === "idle" ? (
                  <Button className="flex-1 gap-2" onClick={session.startMonitor} data-testid="monitor-start-button">
                    <Play className="h-4 w-4" />
                    Start monitor
                  </Button>
                ) : (
                  <>
                    <Button
                      className="flex-1 gap-2"
                      onClick={beginRecording}
                      disabled={saveMut.isPending}
                      data-testid="record-start-button"
                    >
                      <Radio className="h-4 w-4" />
                      Record {RECORD_SECONDS}s ECG
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={session.stopMonitor}
                      title="Stop monitor"
                      data-testid="monitor-stop-button"
                    >
                      <Square className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            )}

            <p
              aria-live="polite"
              data-testid="record-save-status"
              className="min-h-5 font-mono text-xs text-muted-foreground"
            >
              {saveMut.isPending ? "Saving ECG session…" : saveNote}
            </p>

            {session.capture && !saveMut.isPending && (
              <Button
                variant="secondary"
                size="sm"
                className="gap-2"
                onClick={() => saveMut.mutate(session.capture!)}
                data-testid="record-save-retry-button"
              >
                <Save className="h-3.5 w-3.5" />
                Save capture
              </Button>
            )}

            {persistedCapture && (
              <div className="rounded-lg border border-border bg-monitor p-3" data-testid="last-capture-card">
                <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Last saved capture</p>
                <div className="mt-1 flex items-center justify-between">
                  <span className="font-mono text-lg text-ecg">{bpm(persistedCapture.avg_bpm)} bpm</span>
                  <Badge variant="outline" className={`text-[10px] ${QUALITY_BADGE[persistedCapture.quality].className}`}>
                    {QUALITY_BADGE[persistedCapture.quality].label}
                  </Badge>
                </div>
                <p className="mt-1 font-mono text-xs text-muted-foreground">{formatDateTime(persistedCapture.recorded_at)}</p>
                <Link
                  to="/copilot"
                  className={`${buttonVariants({ variant: "secondary", size: "sm" })} mt-2 w-full gap-1.5`}
                  data-testid="capture-ask-copilot-button"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Ask the copilot about this reading
                </Link>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              This monitor generates a <span className="text-sim">synthetic Lead-II signal</span> for development.
              A real ESP32 + AD8232 wearable posts to the device ingest API and every such recording is labelled
              HARDWARE everywhere.
            </p>
          </CardContent>
        </Card>

        {/* Hardware device — ESP32 + AD8232 */}
        <Card className="border-border bg-panel lg:col-span-12" data-testid="device-card">
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle className="font-heading text-lg">Hardware device — ESP32 + AD8232</CardTitle>
              <CardDescription>
                {deviceMode
                  ? "Listening for packets from your wearable (checks every 2 s) — each packet becomes the FINAL ECG below and lands in your history."
                  : "Click Connect, power your wearable, and its ECG packets are captured here as the final ECG."}
              </CardDescription>
            </div>
            <Badge variant="outline" className={`gap-1.5 ${SOURCE_BADGE.device.className}`} data-testid="device-source-badge">
              <span className="h-1.5 w-1.5 animate-ecg-pulse rounded-full bg-hw" />
              {SOURCE_BADGE.device.label}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {!deviceMode ? (
                <Button className="gap-2" onClick={connectDevice} data-testid="device-connect-button">
                  <Usb className="h-4 w-4" />
                  Connect ESP32 device
                </Button>
              ) : (
                <>
                  <Button variant="outline" className="gap-2" onClick={() => setDeviceMode(false)} data-testid="device-stop-button">
                    <Square className="h-4 w-4" />
                    Stop listening
                  </Button>
                  <Button
                    variant="secondary"
                    className="gap-2"
                    disabled={testPacketMut.isPending}
                    onClick={() => testPacketMut.mutate()}
                    data-testid="device-test-packet-button"
                  >
                    <Send className="h-4 w-4" />
                    {testPacketMut.isPending ? "Sending…" : "Send demo test packet"}
                  </Button>
                  <span className="flex items-center gap-2 font-mono text-xs text-ok" data-testid="device-status">
                    <span className="h-2 w-2 animate-ecg-pulse rounded-full bg-ok" />
                    LISTENING — waiting for packets
                  </span>
                </>
              )}
            </div>

            {deviceRec ? (
              <div className="space-y-3 rounded-lg border border-emerald-700/40 bg-monitor p-4" data-testid="device-final-ecg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-xs uppercase tracking-widest text-hw">FINAL ECG — received from your device</p>
                  <span className="font-mono text-xs text-muted-foreground">{formatDateTime(deviceRec.recorded_at)}</span>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-sm">
                  <span className="text-muted-foreground">
                    Avg <span className="text-ecg">{bpm(deviceRec.avg_bpm)}</span> bpm
                  </span>
                  <span className="text-muted-foreground">
                    Range <span className="text-foreground">{deviceRec.min_bpm.toFixed(0)}–{deviceRec.max_bpm.toFixed(0)}</span> bpm
                  </span>
                  <Badge variant="outline" className={QUALITY_BADGE[deviceRec.quality].className}>
                    {QUALITY_BADGE[deviceRec.quality].label}
                  </Badge>
                  <span className="text-muted-foreground">
                    Samples <span className="text-foreground">{deviceRec.sample_count}</span>
                  </span>
                </div>
                {deviceDetailQ.data ? (
                  <WaveformChart waveform={deviceDetailQ.data.waveform} height={200} testId="device-waveform" />
                ) : (
                  <div className="h-40 animate-pulse rounded-lg bg-secondary/60" />
                )}
                <p className="text-xs text-muted-foreground">Saved to your history automatically with the HARDWARE label.</p>
              </div>
            ) : deviceMode ? (
              <p className="py-4 text-center font-mono text-sm text-muted-foreground" data-testid="device-waiting">
                Waiting for the first packet… power your ESP32 (setup below) or send the demo test packet.
              </p>
            ) : null}

            {deviceMode && setupQ.data && (
              <details className="rounded-lg border border-border" data-testid="device-setup-details">
                <summary className="cursor-pointer px-4 py-2 font-mono text-xs uppercase tracking-widest text-lead">
                  Device setup — endpoint, key, patient id, firmware snippet
                </summary>
                <div className="space-y-3 p-4">
                  <p className="text-xs text-muted-foreground">
                    Your ESP32 POSTs one JSON packet per 15-second session. Keep the device key on the
                    hardware only — never inside a browser app.
                  </p>
                  {[
                    { label: "Endpoint", value: `${window.location.origin}${setupQ.data.endpoint}`, testid: "device-copy-endpoint" },
                    { label: "X-Device-Key", value: setupQ.data.device_key, testid: "device-copy-key" },
                    { label: "patient_id", value: setupQ.data.patient_id, testid: "device-copy-patient-id" },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center gap-2">
                      <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">{row.label}</span>
                      <code className="min-w-0 flex-1 truncate rounded bg-monitor px-2 py-1 font-mono text-xs text-foreground">
                        {row.value}
                      </code>
                      <Button size="icon-xs" variant="ghost" onClick={() => copyValue(row.label, row.value)} data-testid={row.testid}>
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  <pre className="overflow-x-auto rounded bg-monitor p-3 font-mono text-[11px] leading-relaxed text-foreground">{`# quick check from any machine (one 15 s session)
curl -X POST ${window.location.origin}${setupQ.data.endpoint} \\
  -H "Content-Type: application/json" \\
  -H "X-Device-Key: ${setupQ.data.device_key}" \\
  -d '{"device_id":"esp32-01","patient_id":"${setupQ.data.patient_id}","msg_id":"1",
       "duration_seconds":15,"avg_bpm":72.0,"min_bpm":65.0,"max_bpm":80.0,
       "quality":"good","waveform":[0.05,0.9,1.2,-0.1]}'`}</pre>
                  <pre className="overflow-x-auto rounded bg-monitor p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">{`// ESP32 sketch outline (Arduino)
// 1) AD8232 OUTPUT -> GPIO34 (ADC1), sample at 250 Hz for 15 s
// 2) R-peak detect -> RR intervals -> avg/min/max BPM + noise-based quality
// 3) one packet per session:
HTTPClient http;
http.begin("<app-url>/api/device/ingest");     // WiFiClientSecure + setInsecure() for HTTPS
http.addHeader("Content-Type", "application/json");
http.addHeader("X-Device-Key", "<device key>");
int code = http.POST(payload);
// payload: {"device_id":"esp32-01","patient_id":"<patient id>","msg_id":"<millis()>",
//           "duration_seconds":15,"avg_bpm":72.0,"min_bpm":65.0,"max_bpm":80.0,
//           "quality":"good","waveform":[...]}`}</pre>
                  <p className="text-xs text-muted-foreground">
                    The demo test packet is generated server-side and pushed through this exact pipeline so
                    you can verify the flow before wiring hardware; a real device sends its own sensor
                    samples with the same request.
                  </p>
                </div>
              </details>
            )}
          </CardContent>
        </Card>

        {/* History */}
        <Card className="border-border bg-panel lg:col-span-12" data-testid="history-card">
          <CardHeader>
            <CardTitle className="font-heading text-lg">My ECG history</CardTitle>
            <CardDescription>
              {recordings.length} saved session{recordings.length === 1 ? "" : "s"} — View shows the full
              waveform, Compare overlays it against your latest recording.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {historyQ.isError ? (
              <p className="text-sm text-err" data-testid="history-error">
                Couldn't load your history — {apiErrorMessage(historyQ.error)}. It will retry automatically.
              </p>
            ) : historyQ.isLoading ? (
              <div className="space-y-2 py-4" data-testid="history-loading">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded-md bg-secondary" />
                ))}
              </div>
            ) : (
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
            )}
          </CardContent>
        </Card>

        {/* Single recording viewer */}
        {viewId && (
          <Card className="border-border bg-panel lg:col-span-12" data-testid="recording-detail-panel">
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="font-heading text-lg">
                  Recording {viewData ? `— ${formatDateTime(viewData.recorded_at)}` : ""}
                </CardTitle>
                <CardDescription>Full waveform and cardiac metrics</CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setViewId(null)} data-testid="recording-detail-close-button">
                Close
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {viewData ? (
                <>
                  <div className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-sm">
                    <span className="text-muted-foreground">
                      Avg <span className="text-ecg">{bpm(viewData.avg_bpm)}</span> bpm
                    </span>
                    <span className="text-muted-foreground">
                      Range{" "}
                      <span className="text-foreground">
                        {viewData.min_bpm.toFixed(0)}–{viewData.max_bpm.toFixed(0)}
                      </span>{" "}
                      bpm
                    </span>
                    <span className="text-muted-foreground">
                      Duration <span className="text-foreground">{viewData.duration_seconds.toFixed(0)}s</span>
                    </span>
                    <span className="text-muted-foreground">
                      Samples <span className="text-foreground">{viewData.sample_count}</span>
                    </span>
                    <Badge variant="outline" className={QUALITY_BADGE[viewData.quality].className}>
                      {QUALITY_BADGE[viewData.quality].label}
                    </Badge>
                    <Badge variant="outline" className={SOURCE_BADGE[viewData.source].className}>
                      {SOURCE_BADGE[viewData.source].label}
                    </Badge>
                  </div>
                  <WaveformChart waveform={viewData.waveform} height={220} />
                </>
              ) : (
                <p className="py-6 text-center font-mono text-sm text-muted-foreground">Loading waveform…</p>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <CompareDialog
        open={compareOpen}
        onOpenChange={setCompareOpen}
        baseId={latest?.id ?? null}
        otherId={compareOtherId}
      />
    </div>
  );
}
