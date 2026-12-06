// Side-by-side (overlaid) comparison of two stored recordings: current/latest vs a
// selected previous one, with delta readouts on every cardiac metric.
import { useMemo } from "react";
import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "@/lib/recharts";
import { downsampleMax } from "@/components/telemetry/WaveformChart";
import { bpm, formatDateTime, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import type { RecordingDetail } from "@/lib/types";

const DS = 8; // 125 Hz → ~15.6 Hz per series for the overlay
const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

function DeltaChip({ delta, unit }: { delta: number; unit: string }) {
  const significant = Math.abs(delta) >= 2;
  const Icon = !significant ? Minus : delta > 0 ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono text-xs ${
        significant ? "text-lead" : "text-muted-foreground"
      }`}
      title="difference vs the latest recording"
    >
      <Icon className="h-3.5 w-3.5" />
      {delta > 0 ? "+" : ""}
      {delta.toFixed(1)}
      {unit}
    </span>
  );
}

interface WaveformCompareProps {
  base: RecordingDetail;
  other: RecordingDetail;
}

export default function WaveformCompare({ base, other }: WaveformCompareProps) {
  const data = useMemo(() => {
    const a = downsampleMax(base.waveform, DS).map((v, i) => ({ i, latest: +v.toFixed(3) }));
    const b = downsampleMax(other.waveform, DS).map((v, i) => ({ i, selected: +v.toFixed(3) }));
    return a.map((p, idx) => ({ t: +(p.i * (125 / DS) / 1000).toFixed(3), latest: p.latest, selected: b[idx]?.selected ?? null }));
  }, [base, other]);

  const rows: Array<{ label: string; base: string; other: string; delta?: number; unit?: string }> = [
    { label: "Average BPM", base: bpm(base.avg_bpm), other: bpm(other.avg_bpm), delta: other.avg_bpm - base.avg_bpm, unit: " bpm" },
    { label: "Min BPM", base: bpm(base.min_bpm), other: bpm(other.min_bpm), delta: other.min_bpm - base.min_bpm, unit: " bpm" },
    { label: "Max BPM", base: bpm(base.max_bpm), other: bpm(other.max_bpm), delta: other.max_bpm - base.max_bpm, unit: " bpm" },
    { label: "Duration", base: `${base.duration_seconds.toFixed(0)}s`, other: `${other.duration_seconds.toFixed(0)}s` },
    { label: "Signal quality", base: QUALITY_BADGE[base.quality].label, other: QUALITY_BADGE[other.quality].label },
    { label: "Source", base: SOURCE_BADGE[base.source].label, other: SOURCE_BADGE[other.source].label },
    { label: "Recorded", base: formatDateTime(base.recorded_at), other: formatDateTime(other.recorded_at) },
  ];

  return (
    <div className="space-y-4">
      <div data-testid="compare-waveform-overlay">
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#14273D" strokeDasharray="2 6" />
            <XAxis
              dataKey="t"
              tick={{ fill: "#64748B", fontSize: 11, fontFamily: MONO }}
              tickFormatter={(v: number) => `${v}s`}
              stroke="#213248"
            />
            <YAxis
              domain={[-0.6, 1.6]}
              tick={{ fill: "#64748B", fontSize: 11, fontFamily: MONO }}
              tickFormatter={(v: number) => `${v}mV`}
              stroke="#213248"
              width={46}
            />
            <Tooltip
              formatter={(value: number, name: string) => [`${value.toFixed(2)} mV`, name]}
              labelFormatter={(label: string) => `t = ${label}s`}
              contentStyle={{
                background: "rgba(18, 29, 43, 0.94)",
                border: "1px solid #213248",
                borderRadius: 8,
                color: "#F0F6FC",
                fontFamily: MONO,
                fontSize: 12,
              }}
            />
            <Legend wrapperStyle={{ fontFamily: MONO, fontSize: 12, color: "#8B949E" }} />
            <Line type="monotone" dataKey="latest" name="Latest recording" stroke="#00F2FE" strokeWidth={1.6} dot={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="selected" name="Selected previous" stroke="#FDBA74" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="overflow-hidden rounded-lg border border-border" data-testid="compare-stats-table">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-panel text-left font-mono text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2 font-medium">Metric</th>
              <th className="px-4 py-2 font-medium">Latest</th>
              <th className="px-4 py-2 font-medium">Selected previous</th>
              <th className="px-4 py-2 font-medium">Δ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-border">
                <td className="px-4 py-2 text-muted-foreground">{r.label}</td>
                <td className="px-4 py-2 font-mono text-foreground">{r.base}</td>
                <td className="px-4 py-2 font-mono text-foreground">{r.other}</td>
                <td className="px-4 py-2">
                  {r.delta !== undefined ? <DeltaChip delta={r.delta} unit={r.unit ?? ""} /> : <span className="text-muted-foreground">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        Comparison is informational only — waveform shape here is rendered from stored samples, not a diagnosis.
      </p>
    </div>
  );
}
