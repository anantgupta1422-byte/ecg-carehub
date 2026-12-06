# IoT-Based Real-Time ECG Telemedicine Monitor with Gen-AI Contextual Chatbot

**ECG Care Hub** — Minor Project, Punjab Engineering College (Deemed to be University), Chandigarh

| | |
|---|---|
| **Team** | Sakshya Kant (24105096) · Anant Gupta (24105090) · Hardik Aneja (24105074) |
| **Guides** | Dr. Sukhwinder Singh · Dr. Satinder Singh Mohar |

> Educational prototype — not a certified medical device. AI answers are explanations, not diagnoses.

---

## 1. Abstract
A low-cost AI/IoT clinical system that reads and filters cardiac biopotentials with an **ESP32 + AD8232**
wearable, streams the telemetry to a web dashboard for **patients and doctors**, stores every session in
**MongoDB**, and adds a **Gen-AI contextual chatbot** that explains each patient's current ECG against their
own recording history — plus a rule-based **analytics dashboard**.

## 2. Problem statement
Traditional ECG equipment is bulky, stationary and expensive; patients struggle to interpret raw ECG data and
get no contextual guidance, and conventional telemedicine devices only transmit data. This project combines a
wearable sensor, a full-stack dashboard and an LLM that uses the patient's history to give meaningful, safe
feedback.

## 3. Objectives → implementation status
| Objective (synopsis) | Status | Where |
|---|---|---|
| Hardware integration — ESP32 + AD8232 analog front-end | ✅ Firmware with DSP + R-peak detection | `firmware/esp32_ecg_monitor/` |
| Live telemetry & waveform visualisation | ✅ Live oscilloscope (simulator) + device ingest, dashboard refresh every 2–10 s | `frontend/src/components/telemetry/` |
| Full-stack dashboard for doctors & patients, history & trends | ✅ Role-based auth, patient monitor, doctor console | `backend/routers/`, `frontend/src/pages/` |
| Gen-AI chatbot using real-time BPM + MongoDB history | ✅ AI Cardiac Copilot (English / हिंदी), history-grounded | `backend/routers/chat.py`, `backend/lib/ecg_context.py` |
| Analytics dashboard (what's going right / wrong) | ✅ AI Analytics page (rule-based insights) | `backend/routers/analytics.py` |

## 4. System architecture
```
 ┌──────────── Wearable ─────────────┐        ┌──────────────── Server (FastAPI) ────────────────┐
 │ AD8232 ──analog──► ESP32 12-bit ADC│ HTTPS  │ /api/device/ingest  (X-Device-Key, idempotent)   │
 │ 250 Hz → HP 0.5 Hz → notch 50 Hz → │──JSON─►│ /api/auth/*  sessions (httpOnly cookie, roles)   │
 │ LP 40 Hz → R-peaks → BPM, quality  │        │ /api/recordings/*  /api/doctor/*                 │
 └────────────────────────────────────┘        │ /api/analytics/*  (measured metrics + rules)      │
                                               │ /api/chat/stream  (SSE) ──► LLM (Claude)          │
 ┌──────── Browser (React) ──────────┐  /api  │        ▲ context = patient's own ECG history     │
 │ Patient: monitor · copilot · stats │◄──────►│        │                                          │
 │ Doctor : patient list → 3 sections │        └────────┼──────────────── MongoDB ─────────────────┘
 └────────────────────────────────────┘                 users · sessions · recordings · assignments · chat_messages
```
**Data flow (as in the synopsis):** raw analog signal → DSP filtering → network transmission → MongoDB logging →
contextual AI analysis → UI display.

### Synopsis plan vs. what was built
| Layer | Synopsis | Implemented | Why |
|---|---|---|---|
| Backend | Node.js + Express | **Python FastAPI** (async, Pydantic) | Same REST design; Python suits signal analysis (R-peaks, RR, quality score) |
| Real-time | Socket.io WebSockets | **HTTPS POST** per 15 s session + polling; **SSE** for chat streaming | Works through any hosting/proxy, ESP32-friendly, idempotent retries |
| Database | MongoDB | **MongoDB** (motor) | as planned |
| Frontend | React + Tailwind + Chart.js/Recharts | **React 19 + TypeScript + Tailwind v4 + Recharts** + shadcn/ui | as planned |
| AI | Google Gemini API, RAG | **Claude Sonnet** via LLM gateway, history-grounded prompt (RAG-style retrieval from MongoDB) | Team's choice; provider is swappable in `backend/routers/chat.py` |

## 5. Hardware
**Components:** ESP32 DevKit V1 · AD8232 ECG module · gel electrodes + 3-lead cable · TP4056 charger + LiPo battery · custom PCB.

| AD8232 | ESP32 |
|---|---|
| 3.3V | 3V3 |
| GND | GND |
| OUTPUT | GPIO34 (ADC1) |
| LO+ | GPIO32 |
| LO− | GPIO33 |
| SDN | 3V3 / NC |

Electrodes: **RA** (red) right chest, **LA** (yellow) left chest, **RL** (green) lower right abdomen.
Run on battery only while electrodes are attached.

**Firmware setup** (`firmware/esp32_ecg_monitor/`):
1. Arduino IDE → Boards: *ESP32 Dev Module*; Library Manager: *ArduinoJson* (v7).
2. Copy `secrets.example.h` → `secrets.h`, fill Wi-Fi, `INGEST_URL`, `DEVICE_KEY`, `PATIENT_ID`
   (all shown in the app: **My monitor → Connect ESP32 device → Device setup**).
3. Upload, open Serial Monitor @115200. Every ~75 s it records 15 s and POSTs one session; the patient's
   dashboard shows it as **FINAL ECG** with a *HARDWARE* badge.

Packet format (`POST /api/device/ingest`, header `X-Device-Key`):
```json
{ "device_id": "esp32-01", "patient_id": "<id>", "msg_id": "<unique per session>",
  "duration_seconds": 15, "avg_bpm": 72.4, "min_bpm": 66.1, "max_bpm": 79.0,
  "quality": "excellent | good | artifact_noise", "waveform": [0.012, 0.031, ...]  // mV @ 125 Hz }
```

## 6. Features
**Patient** — register/login · live Lead-II monitor (simulator, clearly labelled SIMULATED) · 15 s session recorder
(duplicate-safe) · history, waveform viewer, latest-vs-previous comparison · Connect ESP32 device panel ·
**AI Cardiac Copilot** (streams answers, English/Hindi/Hinglish, remembers the conversation, separates simulated vs
hardware data, explains uncertainty, emergency advice → 112) · **AI Analytics** dashboard (heart rate, rhythm
regularity, signal quality %, 4-week / 12-month trends, parameters, insights, CSV download).

**Doctor** — list of assigned patients (assign by email) → per patient: **monitor** (latest ECG, BPM trend,
quality distribution, archive + compare), **copilot conversation** (read-only), **analytics**.

**Security** — salted PBKDF2 password hashes, httpOnly session cookies, server-side role checks: a patient can
only access their own records and chat; a doctor only their assigned patients. API keys live only on the server.

## 7. Measured parameters (honest by design)
From each stored waveform (`backend/lib/ecg_metrics.py`): R-peak count, RR interval mean & variation, rhythm
regularity (RR coefficient of variation < 12 % → regular; noisy strips → undetermined), noise-based signal-quality
score 0–100 %. PR/QRS/QT/ST are **not** reported — a single-lead 15 s strip cannot support them reliably.

## 8. Project structure
```
backend/            FastAPI app
  server.py         app + /api router wiring
  routers/          auth, recordings, doctor, device, chat, analytics
  models/           Pydantic models (users, ecg, doctor, chat, analytics)
  lib/              db, security, recordings, ecg_metrics, ecg_synth, ecg_context, dates
  seed.py           demo accounts + 12 months of simulated recordings
  requirements.txt  .env.example
frontend/           React + TypeScript (Vite)
  src/pages/        Auth, PatientDashboard, Copilot, Analytics, DoctorDashboard, DoctorPatient
  src/components/   telemetry/ (oscilloscope, charts, tables), analytics/, chat/, ui/ (shadcn)
  src/lib/          api.ts (typed fetch), types.ts (mirrors backend models), ecg-sim.ts, session.ts
  src/hooks/        useEcgSession (monitor/recorder), useCopilotChat
firmware/esp32_ecg_monitor/   Arduino sketch + secrets.example.h
docs/               developer notes
```

## 9. Run locally
**Prerequisites:** Python 3.11+, Node 20+ with Yarn, MongoDB 6+ running on `localhost:27017`.

```bash
# backend
cd backend
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                      # then edit values
python seed.py                                            # optional demo data
uvicorn server:app --reload --port 8001

# frontend (new terminal)
cd frontend
yarn install
yarn dev            # http://localhost:3000 — /api is proxied to :8001
```
`emergentintegrations` (LLM gateway client) is listed in `requirements.txt`; if you use your own provider key
instead, replace the `LlmChat` call in `backend/routers/chat.py` with that provider's SDK.

**Demo logins (after `seed.py`)** — doctor `dr.mehta@ecgcarehub.com` / `Doctor@123`;
patients `rahul@ecgcarehub.com`, `priya@ecgcarehub.com` / `Patient@123`.

## 10. Results
- End-to-end flow verified: sensor/simulator → API → MongoDB → dashboards → AI copilot.
- Duplicate-safe saves (refresh/retry never creates a second record).
- Copilot tested for grounding (quotes real readings), Hindi replies, emergency escalation, and strict
  per-patient privacy.

## 11. Future scope
Custom noise-shielded PCB, WebSocket beat-by-beat live streaming from the device, 12-lead support, clinician
alerts for out-of-range readings, PDF reports, and validation against a certified ECG.

## 12. References
- Analog Devices, *AD8232 Single-Lead Heart Rate Monitor Front End* datasheet.
- Espressif, *ESP32 Technical Reference Manual* (ADC).
- Pan J., Tompkins W. J., "A Real-Time QRS Detection Algorithm", IEEE Trans. Biomed. Eng., 1985.
- R. Bristow-Johnson, *Audio EQ Cookbook* (biquad filter design).
