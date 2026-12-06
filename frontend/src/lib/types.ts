// Hand-written mirrors of the backend Pydantic models — nothing infers across the
// HTTP boundary, so keep this file in sync in the same edit as backend/models/*.

export type Role = "patient" | "doctor";

export interface UserPublic {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  created_at: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  full_name: string;
  role: Role;
}

export type EcgQuality = "excellent" | "good" | "artifact_noise";
export type EcgSource = "simulated" | "device";

/** Mirrors models/ecg.py RecordingSummary (list/trend shape — no waveform). */
export interface RecordingSummary {
  id: string;
  patient_id: string;
  recorded_at: string;
  duration_seconds: number;
  avg_bpm: number;
  min_bpm: number;
  max_bpm: number;
  quality: EcgQuality;
  source: EcgSource;
  device_id: string | null;
  sample_count: number;
  rhythm: EcgRhythm | null;
  rr_mean_ms: number | null;
  rr_sd_ms: number | null;
  quality_score: number | null;
}

export type EcgRhythm = "regular" | "irregular" | "undetermined";

/** Mirrors models/ecg.py EcgRecording (detail shape — includes waveform). */
export interface RecordingDetail extends RecordingSummary {
  client_recording_id: string | null;
  notes: string | null;
  waveform: number[];
}

/** Mirrors models/ecg.py RecordingSaveResult. */
export interface RecordingSaveResult {
  recording: RecordingSummary;
  duplicate: boolean;
}

export interface AssignmentCreate {
  patient_email: string;
  note?: string;
}

/** Mirrors models/doctor.py PatientSummary. */
export interface PatientSummary {
  patient: UserPublic;
  assignment_id: string;
  recording_count: number;
  latest_recording: RecordingSummary | null;
}

/** Mirrors models/doctor.py DoctorPatientDetail. */
export interface DoctorPatientDetail {
  patient: UserPublic;
  assignment_id: string;
  recordings: RecordingSummary[];
}

/** Mirrors routers/device.py DeviceSetupInfo — ESP32 provisioning details for the connect panel. */
export interface DeviceSetupInfo {
  endpoint: string;
  method: string;
  header_name: string;
  device_key: string;
  patient_id: string;
  sample_rate_hz: number;
  duration_seconds: number;
}

/** Mirrors models/chat.py ChatMessage. */
export interface ChatMessage {
  id: string;
  patient_id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

export type ChatLanguage = "auto" | "en" | "hi";

/** Mirrors models/chat.py ChatRequest. */
export interface ChatRequest {
  message: string;
  language: ChatLanguage;
}

/** SSE frames emitted by POST /api/chat/stream. */
export type ChatStreamEvent =
  | { type: "user"; message: ChatMessage }
  | { type: "delta"; content: string }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; detail: string };

// ---- AI Analytics dashboard (mirrors backend/models/analytics.py) ----
export type AnalyticsRange = "4w" | "12m";
export type Level = "good" | "warn" | "bad" | "info";

export interface TrendPoint {
  label: string;
  start: string;
  avg_bpm: number | null;
  min_bpm: number | null;
  max_bpm: number | null;
  quality_score: number | null;
  count: number;
}

export interface ParameterRow {
  name: string;
  value: string;
  status: string;
  level: Level;
}

export interface Insight {
  text: string;
  level: "good" | "warn" | "info";
}

export interface OverallStatus {
  status: "normal" | "attention" | "no_data";
  title: string;
  text: string;
}

export interface DeviceStatus {
  connected: boolean;
  label: string;
  last_seen: string | null;
}

export interface AnalyticsResponse {
  patient: UserPublic;
  range: AnalyticsRange;
  total_records: number;
  period_records: number;
  latest: RecordingSummary | null;
  device: DeviceStatus;
  trend: TrendPoint[];
  parameters: ParameterRow[];
  insights: Insight[];
  overall: OverallStatus;
  recent: RecordingSummary[];
}
