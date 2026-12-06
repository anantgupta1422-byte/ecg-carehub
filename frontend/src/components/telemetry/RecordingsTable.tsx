// Recording history table — shared by the patient dashboard and the doctor console.
import { Eye, GitCompareArrows } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { bpm, formatDateTime, formatRelative, QUALITY_BADGE, SOURCE_BADGE } from "@/lib/labels";
import type { RecordingSummary } from "@/lib/types";

interface RecordingsTableProps {
  recordings: RecordingSummary[];
  latestId: string | null;
  viewId: string | null;
  onView: (id: string) => void;
  onCompare: (id: string) => void;
}

export default function RecordingsTable({ recordings, latestId, viewId, onView, onCompare }: RecordingsTableProps) {
  if (recordings.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground" data-testid="recordings-empty">
        No recordings yet — start the monitor and capture your first 15-second ECG session.
      </p>
    );
  }

  return (
    <Table data-testid="recording-history-table">
      <TableHeader>
        <TableRow className="border-border">
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Recorded</TableHead>
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Duration</TableHead>
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Avg BPM</TableHead>
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Range</TableHead>
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Quality</TableHead>
          <TableHead className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Source</TableHead>
          <TableHead className="text-right font-mono text-xs uppercase tracking-wide text-muted-foreground">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {recordings.map((r) => (
          <TableRow key={r.id} className="border-border" data-testid={`recording-row-${r.id}`}>
            <TableCell>
              <div className="font-mono text-sm text-foreground">{formatDateTime(r.recorded_at)}</div>
              <div className="text-xs text-muted-foreground">{formatRelative(r.recorded_at)}</div>
            </TableCell>
            <TableCell className="font-mono text-sm text-foreground">{r.duration_seconds.toFixed(0)}s</TableCell>
            <TableCell className="font-mono text-sm font-medium text-ecg">{bpm(r.avg_bpm)}</TableCell>
            <TableCell className="font-mono text-sm text-muted-foreground">
              {r.min_bpm.toFixed(0)}–{r.max_bpm.toFixed(0)}
            </TableCell>
            <TableCell>
              <Badge variant="outline" className={QUALITY_BADGE[r.quality].className}>
                {QUALITY_BADGE[r.quality].label}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge variant="outline" className={`gap-1.5 ${SOURCE_BADGE[r.source].className}`}>
                {r.source === "simulated" ? (
                  <span className="h-1.5 w-1.5 animate-sim-blink rounded-full bg-sim" />
                ) : (
                  <span className="h-1.5 w-1.5 animate-ecg-pulse rounded-full bg-hw" />
                )}
                {r.source === "simulated" ? "Simulated" : "Device"}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant={viewId === r.id ? "secondary" : "outline"}
                  data-testid={`recording-view-${r.id}`}
                  onClick={() => onView(r.id)}
                >
                  <Eye className="h-3.5 w-3.5" />
                  {viewId === r.id ? "Close" : "View"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={r.id === latestId}
                  title={r.id === latestId ? "This is already the latest recording" : "Compare this recording with the latest"}
                  data-testid={`recording-compare-${r.id}`}
                  onClick={() => onCompare(r.id)}
                >
                  <GitCompareArrows className="h-3.5 w-3.5" />
                  Compare
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
