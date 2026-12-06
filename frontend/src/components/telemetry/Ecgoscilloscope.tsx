// ECG oscilloscope — canvas sweep on clinical grid paper (0.04 s minor / 0.2 s major
// squares), phosphor-glow trace. Redraws the rolling window from the shared sample
// buffer each frame; honors prefers-reduced-motion with a 2 fps snapshot mode.
import { useEffect, useRef } from "react";

const BG = "#070E18";
const GRID_MINOR = "#0E1A2B";
const GRID_MAJOR = "#14273D";
const TRACE = "#00F2FE";
const TRACE_DIM = "#0E7490";
const MUTED = "#8B949E";

interface EcgOscilloscopeProps {
  samplesRef: { current: number[] };
  status: "idle" | "live" | "recording";
  className?: string;
}

export default function EcgOscilloscope({ samplesRef, status, className }: EcgOscilloscopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let lastDraw = 0;

    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (reduced && t - lastDraw < 500) return;
      lastDraw = t;

      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, w, h);

      // ECG paper grid: 10 px minor squares (0.04 s), 50 px major (0.2 s) at 250 Hz.
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 10) {
        ctx.strokeStyle = x % 50 === 0 ? GRID_MAJOR : GRID_MINOR;
        ctx.beginPath();
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 10) {
        ctx.strokeStyle = y % 50 === 0 ? GRID_MAJOR : GRID_MINOR;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
        ctx.stroke();
      }

      const mid = h / 2;
      const mvScale = h / 4; // 1 mV = a quarter of the height
      ctx.fillStyle = MUTED;
      ctx.font = "10px 'JetBrains Mono Variable', ui-monospace, monospace";
      ctx.fillText("+1 mV", 6, mid - mvScale - 4);
      ctx.fillText("0", 6, mid - 4);
      ctx.fillText("-1 mV", 6, mid + mvScale + 12);

      const samples = samplesRef.current;
      if (samples.length > 1) {
        const n = Math.min(samples.length, Math.floor(w)); // 1 px per sample (250 px/s)
        const start = samples.length - n;
        // older trace, dimmed
        ctx.beginPath();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = TRACE_DIM;
        for (let i = 0; i < Math.max(2, n - 40); i++) {
          const x = (i * w) / n;
          const y = mid - samples[start + i] * mvScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        // fresh sweep with phosphor glow
        ctx.beginPath();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = TRACE;
        ctx.shadowColor = "rgba(0, 242, 254, 0.45)";
        ctx.shadowBlur = 8;
        for (let i = Math.max(0, n - 41); i < n; i++) {
          const x = (i * w) / n;
          const y = mid - samples[start + i] * mvScale;
          if (i === Math.max(0, n - 41)) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      if (status === "idle") {
        ctx.fillStyle = "rgba(7, 14, 24, 0.65)";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = MUTED;
        ctx.font = "12px 'JetBrains Mono Variable', ui-monospace, monospace";
        ctx.fillText("MONITOR STANDBY — press START MONITOR", Math.max(20, w / 2 - 145), h / 2);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [samplesRef, status]);

  return (
    <div className={className} data-testid="ecg-oscilloscope">
      <canvas ref={canvasRef} className="h-full w-full rounded-lg" />
    </div>
  );
}
