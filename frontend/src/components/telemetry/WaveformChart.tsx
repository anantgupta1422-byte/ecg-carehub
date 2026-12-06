// Static waveform strip (recharts) for a stored recording, + shared max-pool downsampler.
import { useMemo } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "@/lib/recharts";
import { STORE_HZ } from "@/lib/ecg-sim";

const DS = 4; // 125 Hz stored → ~31 Hz plotted

export function downsampleMax(values: number[], factor: number): number[] {
  if (factor <= 1) return values;
  const out: number[] = [];
  for (let i = 0; i < values.length; i += factor) {
    let m = values[i];
    for (let j = i + 1; j < Math.min(i + factor, values.length); j++) m = Math.max(m, values[j]);
    out.push(m);
  }
  return out;
}

const MONO = "'JetBrains Mono Variable', ui-monospace, monospace";

interface WaveformChartProps {
  waveform: number[];
  color?: string;
  height?: number;
  testId?: string;
}

export default function WaveformChart({ waveform, color = "#00F2FE", height = 220, testId = "waveform-chart" }: WaveformChartProps) {
  const data = useMemo(() => {
    const ds = downsampleMax(waveform, DS);
    const hz = STORE_HZ / DS;
    return ds.map((v, i) => ({ t: +(i / hz).toFixed(3), mv: +v.toFixed(3) }));
  }, [waveform]);

  return (
    <div style={{ height }} data-testid={testId}>
      <ResponsiveContainer width="100%" height="100%">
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
            formatter={(value: number) => [`${value.toFixed(2)} mV`, "Lead II"]}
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
          <Line type="monotone" dataKey="mv" stroke={color} strokeWidth={1.6} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
