// Dialog wrapper that fetches both recordings' details and shows the comparison.
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import WaveformCompare from "@/components/telemetry/WaveformCompare";
import type { RecordingDetail } from "@/lib/types";

interface CompareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  baseId: string | null; // latest recording
  otherId: string | null; // selected previous recording
}

export default function CompareDialog({ open, onOpenChange, baseId, otherId }: CompareDialogProps) {
  const baseQ = useQuery({
    queryKey: ["recordings", "detail", baseId],
    queryFn: () => apiGet<RecordingDetail>(`/recordings/${baseId}`),
    enabled: open && !!baseId,
  });
  const otherQ = useQuery({
    queryKey: ["recordings", "detail", otherId],
    queryFn: () => apiGet<RecordingDetail>(`/recordings/${otherId}`),
    enabled: open && !!otherId && otherId !== baseId,
  });

  const ready = baseQ.data && otherQ.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" data-testid="compare-modal">
        <DialogHeader>
          <DialogTitle className="font-heading">ECG comparison — latest vs selected</DialogTitle>
          <DialogDescription>
            Overlaid waveforms and cardiac metrics, current recording against the previous one you picked.
          </DialogDescription>
        </DialogHeader>
        {ready ? (
          <WaveformCompare base={baseQ.data} other={otherQ.data} />
        ) : (
          <p className="py-10 text-center font-mono text-sm text-muted-foreground" data-testid="compare-loading">
            Loading waveforms…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
