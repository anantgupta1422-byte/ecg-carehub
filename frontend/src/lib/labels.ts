// Shared badge maps + formatters for ECG data (single source of truth for both dashboards).
import { format, formatDistanceToNow } from "date-fns";
import type { EcgQuality, EcgSource } from "@/lib/types";

export const QUALITY_BADGE: Record<EcgQuality, { label: string; className: string }> = {
  excellent: { label: "Excellent signal", className: "text-ok border-emerald-600/40 bg-emerald-500/10" },
  good: { label: "Good signal", className: "text-lead border-sky-600/40 bg-sky-500/10" },
  artifact_noise: { label: "Artifact / noise", className: "text-warn border-amber-600/40 bg-amber-500/10" },
};

export const SOURCE_BADGE: Record<EcgSource, { label: string; className: string }> = {
  simulated: { label: "SIMULATED · SYNTHETIC LEAD II", className: "bg-simbg text-sim border-amber-700/50" },
  device: { label: "HARDWARE · ESP32 + AD8232", className: "bg-hwbg text-hw border-emerald-600/50" },
};

export function formatDateTime(iso: string): string {
  return format(new Date(iso), "d MMM yyyy, HH:mm");
}

export function formatRelative(iso: string): string {
  return formatDistanceToNow(new Date(iso), { addSuffix: true });
}

export function bpm(n: number): string {
  return `${n.toFixed(1)}`;
}
