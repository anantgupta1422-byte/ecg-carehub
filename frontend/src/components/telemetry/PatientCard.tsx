// Patient card for the doctor's directory — click to open the telemetry view.
import { ChevronRight, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { bpm, formatRelative, QUALITY_BADGE } from "@/lib/labels";
import type { PatientSummary } from "@/lib/types";

interface PatientCardProps {
  summary: PatientSummary;
  selected: boolean;
  busy: boolean;
  onOpen: () => void;
  onUnassign: () => void;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export default function PatientCard({ summary, selected, busy, onOpen, onUnassign }: PatientCardProps) {
  const { patient, latest_recording } = summary;
  return (
    <Card
      size="sm"
      className={`group cursor-pointer border-border bg-panel transition-colors hover:border-lead/60 ${
        selected ? "border-lead ring-1 ring-lead/60" : ""
      }`}
      data-testid={`patient-card-${patient.email}`}
      onClick={onOpen}
    >
      <div className="flex items-center gap-3 p-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lead/15 font-mono text-sm text-lead">
          {initials(patient.full_name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-heading text-sm font-medium text-foreground">{patient.full_name}</div>
          <div className="truncate font-mono text-xs text-muted-foreground">{patient.email}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {latest_recording ? (
              <>
                <span className="font-mono text-xs text-ecg">{bpm(latest_recording.avg_bpm)} bpm avg</span>
                <Badge variant="outline" className={`px-1.5 py-0 text-[10px] ${QUALITY_BADGE[latest_recording.quality].className}`}>
                  {QUALITY_BADGE[latest_recording.quality].label}
                </Badge>
                <span className="text-[11px] text-muted-foreground">{formatRelative(latest_recording.recorded_at)}</span>
              </>
            ) : (
              <span className="text-[11px] text-muted-foreground">No recordings yet</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={busy}
            title="Unassign this patient from your list"
            data-testid={`unassign-button-${patient.email}`}
            onClick={(e) => {
              e.stopPropagation();
              onUnassign();
            }}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
          <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-lead" />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">{summary.recording_count} recordings</span>
        <Button size="xs" variant="ghost" className="text-lead" data-testid={`open-patient-button-${patient.email}`} onClick={(e) => { e.stopPropagation(); onOpen(); }}>
          Open telemetry
        </Button>
      </div>
    </Card>
  );
}
