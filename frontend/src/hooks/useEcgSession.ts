// useEcgSession — owns the simulated monitor: live waveform buffer, live BPM and
// the 15-second capture flow. Started only from user actions (no mount effects),
// so React StrictMode's double-invoked effects can never double-run it.
import { useCallback, useEffect, useRef, useState } from "react";
import { EcgSim, SIM_HZ, STORE_HZ } from "@/lib/ecg-sim";
import type { EcgQuality } from "@/lib/ecg-sim";

export const RECORD_SECONDS = 15;
const SCOPE_SAMPLES = 5 * SIM_HZ; // ~5 s rolling trace window
const UI_INTERVAL_MS = 250;

export type MonitorStatus = "idle" | "live" | "recording";

export interface RecordingCapture {
  waveform: number[]; // stored at STORE_HZ
  avgBpm: number;
  minBpm: number;
  maxBpm: number;
  quality: EcgQuality;
  durationSeconds: number;
}

export interface EcgSession {
  status: MonitorStatus;
  bpm: number | null;
  recordElapsed: number;
  capture: RecordingCapture | null;
  quality: EcgQuality | null;
  samplesRef: { current: number[] };
  startMonitor: () => void;
  startRecording: () => void;
  stopMonitor: () => void;
  clearCapture: () => void;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

interface UseEcgSessionOpts {
  /** Fired once when a 15 s capture completes — a user-action chain, not a mount effect. */
  onCaptureComplete?: (capture: RecordingCapture) => void;
}

export function useEcgSession(opts?: UseEcgSessionOpts): EcgSession {
  const onCaptureRef = useRef(opts?.onCaptureComplete);
  onCaptureRef.current = opts?.onCaptureComplete;
  const [status, setStatus] = useState<MonitorStatus>("idle");
  const [bpm, setBpm] = useState<number | null>(null);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [capture, setCapture] = useState<RecordingCapture | null>(null);

  const simRef = useRef<EcgSim | null>(null);
  const rafRef = useRef<number | null>(null);
  const generatedRef = useRef(0);
  const startedAtRef = useRef(0);
  const recordRef = useRef<{ startMs: number; samples: number[] } | null>(null);
  const samplesRef = useRef<number[]>([]);
  const lastUiRef = useRef(0);

  const finishRecording = useCallback(() => {
    const sim = simRef.current;
    const rec = recordRef.current;
    recordRef.current = null;
    if (!sim || !rec) return;
    const stats = sim.bpmStats(rec.startMs, rec.startMs + RECORD_SECONDS * 1000);
    const fallback = sim.liveBpm() ?? sim.baseBpm;
    const waveform = rec.samples.filter((_, i) => i % (SIM_HZ / STORE_HZ) === 0);
    const cap: RecordingCapture = {
      waveform,
      avgBpm: round1(stats?.avg ?? fallback),
      minBpm: round1(stats?.min ?? fallback),
      maxBpm: round1(stats?.max ?? fallback),
      quality: sim.quality,
      durationSeconds: round1(rec.samples.length / SIM_HZ),
    };
    setCapture(cap);
    onCaptureRef.current?.(cap);
    setStatus("live");
    setRecordElapsed(0);
  }, []);

  const startMonitor = useCallback(() => {
    if (rafRef.current !== null) return; // already running
    simRef.current = new EcgSim();
    generatedRef.current = 0;
    startedAtRef.current = performance.now();
    samplesRef.current = [];
    recordRef.current = null;
    lastUiRef.current = 0;
    setStatus("live");
    setBpm(null);

    const step = () => {
      const sim = simRef.current;
      if (!sim) return;
      const simMs = performance.now() - startedAtRef.current;
      const target = Math.floor((simMs / 1000) * SIM_HZ);
      let guard = 0;
      while (generatedRef.current < target && guard < SIM_HZ * 2) {
        const v = sim.sampleAt((generatedRef.current * 1000) / SIM_HZ);
        samplesRef.current.push(v);
        if (samplesRef.current.length > SCOPE_SAMPLES) samplesRef.current.shift();
        recordRef.current?.samples.push(v);
        generatedRef.current++;
        guard++;
      }
      const nowMs = performance.now();
      if (nowMs - lastUiRef.current > UI_INTERVAL_MS) {
        lastUiRef.current = nowMs;
        setBpm(sim.liveBpm());
        const rec = recordRef.current;
        if (rec) setRecordElapsed((simMs - rec.startMs) / 1000);
      }
      const rec = recordRef.current;
      if (rec && simMs - rec.startMs >= RECORD_SECONDS * 1000) finishRecording();
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  }, [finishRecording]);

  const startRecording = useCallback(() => {
    if (!simRef.current || rafRef.current === null) return; // monitor must be live
    recordRef.current = { startMs: performance.now() - startedAtRef.current, samples: [] };
    setRecordElapsed(0);
    setStatus("recording");
  }, []);

  const stopMonitor = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    simRef.current = null;
    recordRef.current = null;
    samplesRef.current = [];
    setStatus("idle");
    setBpm(null);
    setRecordElapsed(0);
  }, []);

  const clearCapture = useCallback(() => setCapture(null), []);

  // Only cleanup on unmount — never start anything on mount (StrictMode-safe).
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      simRef.current = null;
    },
    [],
  );

  return {
    status,
    bpm,
    recordElapsed,
    capture,
    quality: simRef.current?.quality ?? null,
    samplesRef,
    startMonitor,
    startRecording,
    stopMonitor,
    clearCapture,
  };
}
