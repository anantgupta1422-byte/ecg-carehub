// Client-side ECG synthesis — SIMULATED data only (the UI always labels it).
// Mirrors the math in backend/seed.py so seeded history and live captures look alike.

export type EcgQuality = "excellent" | "good" | "artifact_noise";

export const SIM_HZ = 250; // live generation rate
export const STORE_HZ = 125; // rate at which waveforms are persisted

interface WaveComponent {
  mu: number; // ms relative to the R peak
  sigma: number; // ms
  amp: number; // mV
}

// Lead-II style PQRST complex.
const PQRST: WaveComponent[] = [
  { mu: -160, sigma: 25, amp: 0.15 }, // P wave
  { mu: -30, sigma: 8, amp: -0.12 }, // Q
  { mu: 0, sigma: 12, amp: 1.2 }, // R peak
  { mu: 35, sigma: 10, amp: -0.25 }, // S
  { mu: 200, sigma: 40, amp: 0.3 }, // T wave
];

const NOISE_SIGMA: Record<EcgQuality, number> = {
  excellent: 0.008,
  good: 0.03,
  artifact_noise: 0.12,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Box–Muller standard normal. */
export function randn(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Quality for a new session — mostly clean, sometimes noisy, like real skin contact. */
export function pickQuality(): EcgQuality {
  const r = Math.random();
  if (r < 0.5) return "excellent";
  if (r < 0.85) return "good";
  return "artifact_noise";
}

/** One beat's PQRST deflection (mV) at `tMs` relative to the R peak. */
export function beatWave(tMs: number): number {
  let v = 0;
  for (const c of PQRST) v += c.amp * Math.exp(-((tMs - c.mu) ** 2) / (2 * c.sigma * c.sigma));
  return v;
}

export interface SimBeat {
  atMs: number;
  rrMs: number;
}

/** Continuous single-lead ECG stream: sinus rhythm with drift, baseline wander and noise. */
export class EcgSim {
  readonly quality: EcgQuality;
  readonly baseBpm: number;
  private beats: SimBeat[] = [];
  private nextBeatMs = 0;
  private walk = 0;

  constructor(opts?: { baseBpm?: number; quality?: EcgQuality }) {
    this.baseBpm = opts?.baseBpm ?? clamp(62 + randn() * 9, 55, 95);
    this.quality = opts?.quality ?? pickQuality();
  }

  /** Sample (mV) at sim-time `tMs`. tMs must be non-decreasing across calls. */
  sampleAt(tMs: number): number {
    const beats = this.beats;
    while (this.nextBeatMs <= tMs) {
      const drift = 5 * Math.sin((tMs / 1000) * ((2 * Math.PI) / 45));
      this.walk = clamp(this.walk + randn() * 1.2, -6, 6);
      const hr = clamp(this.baseBpm + drift + this.walk, 45, 130);
      const rr = 60000 / hr;
      const prev = beats.length > 0 ? beats[beats.length - 1] : undefined;
      beats.push({ atMs: this.nextBeatMs, rrMs: prev ? this.nextBeatMs - prev.atMs : rr });
      this.nextBeatMs += rr;
      if (beats.length > 2000) beats.splice(0, beats.length - 1000);
    }
    const last = beats[beats.length - 1];
    const phase = tMs - last.atMs;
    const wander =
      0.05 * Math.sin((tMs / 1000) * 2 * Math.PI * 0.25) +
      0.02 * Math.sin((tMs / 1000) * 2 * Math.PI * 0.1);
    return beatWave(phase) + wander + randn() * NOISE_SIGMA[this.quality];
  }

  /** Smoothed live BPM (median of the last few completed RR intervals). */
  liveBpm(): number | null {
    const rrs = this.beats
      .filter((b) => b.rrMs > 0)
      .slice(-5)
      .map((b) => 60000 / b.rrMs);
    if (rrs.length < 2) return null;
    rrs.sort((a, b) => a - b);
    const mid = Math.floor(rrs.length / 2);
    return rrs.length % 2 ? rrs[mid] : (rrs[mid - 1] + rrs[mid]) / 2;
  }

  /** HR stats from RR intervals of beats inside [fromMs, toMs] — the 15 s capture summary. */
  bpmStats(fromMs: number, toMs: number): { avg: number; min: number; max: number } | null {
    const rrs = this.beats
      .filter((b) => b.atMs >= fromMs && b.atMs <= toMs && b.rrMs > 0)
      .map((b) => 60000 / b.rrMs);
    if (rrs.length === 0) return null;
    const avg = rrs.reduce((a, b) => a + b, 0) / rrs.length;
    return { avg, min: Math.min(...rrs), max: Math.max(...rrs) };
  }
}
