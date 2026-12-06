// "Play" a stored recording — dialog with its full waveform and stats.
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { bpm, formatDateTime, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import WaveformChart from "@/components/telemetry/WaveformChart";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { RecordingDetail } from "@/lib/types";

export default function RecordingViewDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["recordings", "detail", id],
    queryFn: () => apiGet<RecordingDetail>(`/recordings/${id}`),
    enabled: !!id,
  });
  const r = q.data;
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl" data-testid="recording-view-dialog">
        <DialogHeader>
          <DialogTitle className="font-heading">{r ? `Recording — ${formatDateTime(r.recorded_at)}` : "Recording"}</DialogTitle>
          <DialogDescription>Full stored waveform (Lead II, 125 Hz)</DialogDescription>
        </DialogHeader>
        {r ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-sm">
              <span className="text-muted-foreground">
                Avg <span className="text-ecg">{bpm(r.avg_bpm)}</span> bpm
              </span>
              <span className="text-muted-foreground">
                Range <span className="text-foreground">{r.min_bpm.toFixed(0)}–{r.max_bpm.toFixed(0)}</span>
              </span>
              {r.rhythm && <span className="capitalize text-muted-foreground">Rhythm <span className="text-foreground">{r.rhythm}</span></span>}
              <Badge variant="outline" className={QUALITY_BADGE[r.quality].className}>{QUALITY_BADGE[r.quality].label}</Badge>
              <Badge variant="outline" className={SOURCE_BADGE[r.source].className}>{SOURCE_BADGE[r.source].label}</Badge>
            </div>
            <WaveformChart waveform={r.waveform} height={240} testId="recording-view-waveform" />
          </div>
        ) : (
          <p className="py-10 text-center font-mono text-sm text-muted-foreground">Loading waveform…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
