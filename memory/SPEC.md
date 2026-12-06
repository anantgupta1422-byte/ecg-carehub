# ECG Care Hub — Living Spec

## What it is (Phase 1 — COMPLETE)
IoT ECG telemedicine web app per Minor_Project_Synopsis_ECG.pdf. Phase 1 shipped:
role-based auth, patient ECG monitor + recording history + comparison, doctor console
with assigned patients + trends, and the ESP32 device-ingest API. Phase 2 (user-approved,
NOT built yet): patient-specific Gen-AI chatbot over current+past ECG (provider choice
locked in by user: **Claude via Emergent LLM key**) and an AI analytics dashboard
("what they're doing right/wrong").

## Stack & layout
- Backend: FastAPI + motor (Mongo `app` db), port 8001, routers under `/api` via server.py.
  - `routers/auth.py` (/api/auth/*), `routers/recordings.py` (/api/recordings/*),
    `routers/doctor.py` (/api/doctor/*), `routers/device.py` (/api/device/*)
  - `lib/security.py` — pbkdf2 password hashing, httpOnly cookie sessions (cookie `ecg_session`,
    sessions collection, 7-day TTL), `require_patient` / `require_doctor` / `require_patient_access`
  - `lib/recordings.py` — duplicate-safe recording upsert keyed on (patient_id, client_recording_id)
- Frontend: Vite + React 19 + TS strict, port 3000. Pages: Auth (/), PatientDashboard (/patient),
  DoctorDashboard (/doctor). Session cache in `lib/session.ts` (beginSession/endSession clear query cache).
  Live monitor: `lib/ecg-sim.ts` (PQRST gaussians, 250 Hz) + `hooks/useEcgSession.ts` (15 s capture)
  + `components/telemetry/EcgOscilloscope.tsx` (canvas scope, phosphor trace).

## Data model (mirrored by hand in frontend/src/lib/types.ts)
- `users` — id(uuid), email(unique), full_name, role("patient"|"doctor"), hashed_password, created_at
- `sessions` — token(unique), user_id, created_at, expires_at (TTL index)
- `recordings` — id, patient_id, client_recording_id (unique w/ patient_id, sparse), recorded_at,
  duration_seconds, avg/min/max_bpm, quality("excellent"|"good"|"artifact_noise"),
  source("simulated"|"device"), device_id, notes, waveform[](mV floats, 125 Hz)
- `assignments` — id, doctor_id, patient_id (unique pair), created_at, note

## Key flows
- Patient: login → Start monitor (simulated live Lead-II waveform + BPM) → Record 15s ECG →
  auto-save (client_recording_id = uuid generated at capture START → refresh/double-save can't
  duplicate; server returns duplicate=true) → history table → View waveform → Compare vs latest
  (overlaid waveforms + delta stats).
- Doctor: login → patient directory (assign by registered email, unassign) → open patient →
  latest ECG (auto-refresh 10 s — also updates on device ingest) → BPM trend (60–100 band) →
  quality distribution → full archive w/ view + compare.
- Role isolation: patients read only own recordings; doctors only assigned patients (403 otherwise).
- Simulated-vs-hardware rule: UI always labels data source (amber SIMULATED / emerald HARDWARE).

## Cardio Copilot — AI ECG chatbot (Phase 2a, COMPLETE)
- Model: Claude `claude-sonnet-5-5` via EMERGENT_LLM_KEY (backend/.env, server-side only), emergentintegrations
  LlmChat, SSE streaming (`X-Accel-Buffering: no`).
- Routes (routers/chat.py): GET /api/chat/messages (patient own), POST /api/chat/stream (patient; SSE frames
  user/delta/done/error), DELETE /api/chat/messages (SOFT clear → archived=true), GET
  /api/chat/patients/{id}/messages (assigned doctor, read-only).
- Grounding (lib/ecg_context.py): system prompt rebuilt per message from THIS patient's latest + 19 previous
  recordings (source SIMULATED/HARDWARE labels, quality reliability, waveform features from stored samples,
  reliable-only history stats); last 20 non-archived turns replayed as history. patient_id comes from the session
  only → no cross-patient leakage.
- Guardrails: no diagnosis/prescription/false reassurance, uncertainty explained, clinician review advice,
  emergency → "call 112 / ER" first, language auto|en|hi (Devanagari / Hinglish).
- `chat_messages` collection: id, patient_id, role, content, created_at, archived?
- Frontend: /copilot page (patient; nav "AI Cardiac Copilot"), language toggle, suggestion chips, streaming
  bubbles, context + safety cards; doctor console shows read-only "AI Copilot conversation" card.
- Remaining Phase 2b: none — AI Analytics shipped (see below).

## AI Analytics dashboard (Phase 2b, COMPLETE) — matches customer mock
- GET /api/analytics/patients/{patient_id}?range=4w|12m (patient own / assigned doctor; 401/403/422 guarded).
  Fixed transparent rules, NO AI calls (customer choice). Returns stat data, trend buckets (28 daily / 12 monthly),
  parameter rows, insights, overall banner, device status (connected if device packet < 10 min), recent 5.
- Per-recording measurements (lib/ecg_metrics.py, stored at save time, backfilled lazily): r_peaks, rr_mean_ms,
  rr_sd_ms, rhythm (regular if RR CV < 0.12; undetermined when noisy), quality_score 0-100 from noise index.
  Customer choice: show ONLY measured params — no PR/QRS/QTc/ST.
- Frontend: components/analytics/AnalyticsDashboard.tsx (mode patient|doctor). Patient /analytics with live
  "AI Health Assistant" mini-chat (shared hook hooks/useCopilotChat.ts, "Powered by Claude"); doctor sees it read-only.
  Recent recordings: ▶ = RecordingViewDialog, ⬇ = CSV (lib/download.ts, client-side).
- Navigation: patient nav = My monitor /patient, AI Cardiac Copilot /copilot, AI Analytics /analytics.
  Doctor nav = My patients /doctor (list) → /doctor/patients/:id/(monitor|copilot|analytics).
- Seed adds ~22 older recordings per demo patient over 12 months (idempotent).

## Device ingest (for real ESP32+AD8232 later)
POST /api/device/ingest with header `X-Device-Key: <ECG_DEVICE_KEY from backend/.env>`.
Body: {device_id, patient_id, msg_id?, duration_seconds, avg_bpm, min_bpm, max_bpm, quality,
waveform[], recorded_at?}. msg_id = idempotency key. Source stored as "device".

## Connect-Device flow (Phase 1.5)
Patient dashboard → "Hardware device — ESP32 + AD8232" card → **Connect ESP32 device** button:
- Puts the dashboard in listening mode (polls /recordings/mine every 2 s; only ids unknown at
  connect time count — no clock-skew issues).
- GET /api/device/setup-info (patient session) → {endpoint, device_key, patient_id} shown with
  copy buttons + curl + ESP32 sketch outline in the collapsible setup details.
- POST /api/device/test-packet (patient session) → one server-generated packet pushed through
  the exact ingest pipeline (source="device", device_id="esp32-demo", notes flag it as demo) so
  the flow is verifiable before hardware is wired.
- When a packet lands: FINAL ECG panel (waveform + BPM stats + HARDWARE badge), auto-saved to
  history; doctor console shows the same recording with the HARDWARE badge.

## Demo accounts (also in memory/test_credentials.md)
- Doctor: dr.mehta@ecgcarehub.com / Doctor@123
- Patients: rahul@ecgcarehub.com / Patient@123 (12 seeded recordings),
  priya@ecgcarehub.com / Patient@123 (9 seeded)
- Re-seed: `cd /app/backend && python seed.py` (idempotent; drop `recordings` first for fresh dates,
  then re-run seed — it reapplies indexes).

## Verification status
Tier 1 clean: 22/22 API smoke (localhost + public ingress), yarn typecheck clean, full browser
happy path (both roles) with no failing requests. The two console 401s on the auth page are the
expected /api/auth/me session probes when logged out.
