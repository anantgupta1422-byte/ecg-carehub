// Recording downloads — CSV built client-side from the stored waveform (no extra endpoint).
import { apiGet } from "@/lib/api";
import { STORE_HZ } from "@/lib/ecg-sim";
import type { RecordingDetail } from "@/lib/types";

export async function downloadRecordingCsv(id: string): Promise<void> {
  const rec = await apiGet<RecordingDetail>(`/recordings/${id}`);
  const header = [
    `# ECG Care Hub recording ${rec.id}`,
    `# recorded_at,${rec.recorded_at}`,
    `# source,${rec.source}${rec.device_id ? ` (${rec.device_id})` : ""}`,
    `# avg_bpm,${rec.avg_bpm},min_bpm,${rec.min_bpm},max_bpm,${rec.max_bpm}`,
    `# quality,${rec.quality},quality_score,${rec.quality_score ?? ""}`,
    `# rhythm,${rec.rhythm ?? ""},rr_mean_ms,${rec.rr_mean_ms ?? ""},rr_sd_ms,${rec.rr_sd_ms ?? ""}`,
    `# sample_rate_hz,${STORE_HZ}`,
    "time_s,lead_ii_mv",
  ];
  const rows = rec.waveform.map((v, i) => `${(i / STORE_HZ).toFixed(3)},${v}`);
  const blob = new Blob([[...header, ...rows].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ecg-${rec.recorded_at.slice(0, 16).replace(/[:T]/g, "-")}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
