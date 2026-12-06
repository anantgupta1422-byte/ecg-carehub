"""Builds the per-patient grounding briefing for the copilot.

Only THIS patient's records are ever read (query keyed on patient_id taken from the
session), so one patient's data can never reach another patient's chatbot.
"""

import statistics
from datetime import datetime, timezone

from lib.db import db
from models.ecg import ensure_utc

HISTORY_LIMIT = 20
SOURCE_LABEL = {
    "simulated": "SIMULATED (synthetic software signal, NOT from a real sensor)",
    "device": "HARDWARE (real ESP32 + AD8232 sensor packet)",
}
QUALITY_LABEL = {
    "excellent": "excellent (reliable)",
    "good": "good (reliable)",
    "artifact_noise": "artifact/noise (LOW reliability — interpret cautiously)",
}


def _waveform_features(wave: list[float], hz: int = 125) -> str:
    """Simple, honest waveform descriptors from stored samples (not a diagnosis)."""
    if len(wave) < hz:
        return "waveform too short to describe"
    # R-peak detection: local maxima above 0.6 mV at least 250 ms apart.
    peaks: list[int] = []
    refractory = int(0.25 * hz)
    for i in range(1, len(wave) - 1):
        if wave[i] > 0.6 and wave[i] >= wave[i - 1] and wave[i] >= wave[i + 1]:
            if not peaks or i - peaks[-1] > refractory:
                peaks.append(i)
    amps = [wave[i] for i in peaks]
    baseline = statistics.median(wave)
    # noise estimate: spread of sample-to-sample differences
    diffs = [abs(b - a) for a, b in zip(wave, wave[1:])]
    noise = statistics.median(diffs)
    parts = [f"{len(peaks)} R-peaks detected in {len(wave) / hz:.0f}s"]
    if amps:
        parts.append(f"mean R amplitude {statistics.mean(amps):.2f} mV")
        if len(amps) > 2:
            parts.append(f"R amplitude variation ±{statistics.pstdev(amps):.2f} mV")
    if len(peaks) > 2:
        rr = [(b - a) / hz * 1000 for a, b in zip(peaks, peaks[1:])]
        parts.append(f"RR interval {statistics.mean(rr):.0f} ms (variation ±{statistics.pstdev(rr):.0f} ms)")
    parts.append(f"baseline {baseline:.2f} mV, sample-noise index {noise:.3f}")
    return "; ".join(parts)


def _fmt_when(dt: datetime | None) -> str:
    dt = ensure_utc(dt) or datetime.now(timezone.utc)
    return dt.strftime("%d %b %Y %H:%M UTC")


async def build_patient_context(patient_id: str, full_name: str) -> str:
    docs = (
        await db.recordings.find({"patient_id": patient_id})
        .sort("recorded_at", -1)
        .to_list(HISTORY_LIMIT)
    )
    total = await db.recordings.count_documents({"patient_id": patient_id})
    lines = [f"PATIENT: {full_name}", f"TOTAL ECG RECORDINGS ON FILE: {total}"]
    if not docs:
        lines.append("NO ECG RECORDINGS YET — the patient has not captured any session.")
        return "\n".join(lines)

    latest = docs[0]
    lines += [
        "",
        "LATEST (CURRENT) RECORDING:",
        f"- recorded: {_fmt_when(latest.get('recorded_at'))}",
        f"- data source: {SOURCE_LABEL.get(latest.get('source', 'simulated'))}",
        f"- signal quality: {QUALITY_LABEL.get(latest['quality'], latest['quality'])}",
        f"- heart rate: avg {latest['avg_bpm']:.1f} bpm, min {latest['min_bpm']:.1f}, max {latest['max_bpm']:.1f}",
        f"- duration: {latest['duration_seconds']:.0f}s",
        f"- waveform features: {_waveform_features(latest.get('waveform') or [])}",
    ]

    previous = docs[1:]
    if previous:
        lines += ["", f"PREVIOUS RECORDINGS (newest first, {len(previous)} shown):"]
        for d in previous:
            lines.append(
                f"- {_fmt_when(d.get('recorded_at'))} | avg {d['avg_bpm']:.1f} bpm "
                f"(range {d['min_bpm']:.0f}-{d['max_bpm']:.0f}) | quality {d['quality']} | "
                f"source {d.get('source', 'simulated')}"
            )
        reliable = [d for d in previous if d["quality"] != "artifact_noise"]
        if len(reliable) >= 3:
            avgs = [d["avg_bpm"] for d in reliable]
            lines += [
                "",
                "HISTORY STATISTICS (reliable recordings only):",
                f"- mean of averages {statistics.mean(avgs):.1f} bpm, lowest {min(avgs):.1f}, highest {max(avgs):.1f}",
                f"- latest vs historical mean: {latest['avg_bpm'] - statistics.mean(avgs):+.1f} bpm",
            ]
        else:
            lines += ["", "HISTORY STATISTICS: not enough reliable previous recordings (<3) for a trend comparison."]
    else:
        lines += ["", "PREVIOUS RECORDINGS: none — only one recording exists, no comparison possible."]

    sources = {d.get("source", "simulated") for d in docs}

    # Month-by-month summary of the WHOLE history (beyond the detailed recent list).
    pipeline = [
        {"$match": {"patient_id": patient_id}},
        {
            "$group": {
                "_id": {"y": {"$year": "$recorded_at"}, "m": {"$month": "$recorded_at"}},
                "n": {"$sum": 1},
                "avg": {"$avg": "$avg_bpm"},
                "lo": {"$min": "$min_bpm"},
                "hi": {"$max": "$max_bpm"},
                "noisy": {"$sum": {"$cond": [{"$eq": ["$quality", "artifact_noise"]}, 1, 0]}},
                "device": {"$sum": {"$cond": [{"$eq": ["$source", "device"]}, 1, 0]}},
                "irregular": {"$sum": {"$cond": [{"$eq": ["$rhythm", "irregular"]}, 1, 0]}},
            }
        },
        {"$sort": {"_id.y": 1, "_id.m": 1}},
    ]
    months = await db.recordings.aggregate(pipeline).to_list(120)
    if months and total > len(docs):
        lines += ["", f"FULL HISTORY BY MONTH (all {total} recordings):"]
        for mo in months:
            label = datetime(mo["_id"]["y"], mo["_id"]["m"], 1).strftime("%b %Y")
            lines.append(
                f"- {label}: {mo['n']} recordings, mean avg {mo['avg']:.1f} bpm (lowest {mo['lo']:.0f}, highest {mo['hi']:.0f}), "
                f"{mo['noisy']} noisy, {mo['irregular']} irregular-spacing, {mo['device']} hardware / {mo['n'] - mo['device']} simulated"
            )
        all_sources = await db.recordings.distinct("source", {"patient_id": patient_id})
        sources = set(all_sources) or sources
    if sources == {"simulated"}:
        lines += ["", "NOTE: ALL recordings shown are SIMULATED data, not real sensor readings."]
    elif "simulated" in sources:
        lines += ["", "NOTE: history MIXES simulated and real hardware recordings — always say which is which."]
    return "\n".join(lines)


SYSTEM_TEMPLATE = """You are "Cardio Copilot", the ECG assistant inside ECG Care Hub, a student IoT \
telemedicine project (ESP32 + AD8232 single-lead ECG). You talk with ONE patient about THEIR OWN ECG \
recordings, listed in the briefing below. That briefing is the ONLY patient data you have.

RULES — follow all of them:
1. Ground every statement about the patient's heart in the briefing. Quote real numbers (bpm, dates, \
quality). Never invent readings, intervals, rhythms or findings that are not in the briefing.
2. Always make clear whether a reading is SIMULATED (synthetic software signal) or HARDWARE (real \
sensor). Simulated data says nothing about the patient's real heart — say so whenever relevant.
3. Compare current vs previous readings only when the briefing has enough reliable data; otherwise \
say that a comparison isn't possible yet and why. Treat "artifact/noise" recordings as low reliability.
4. You are NOT a doctor and a single-lead ECG cannot diagnose. Never give a diagnosis (no "you have \
arrhythmia/AFib/heart disease"), never prescribe or change medication, and never give false \
reassurance ("your heart is perfectly fine"). Explain uncertainty plainly.
5. Explain heart rate, waveform parts (P wave, QRS, T wave, RR interval), signal quality and trends \
in simple everyday words. Normal resting adult heart rate is roughly 60-100 bpm.
6. Recommend routine tracking, or review by their clinician, when readings are outside 60-100 bpm, \
trending, noisy, or when the patient is worried.
7. EMERGENCY: if the patient mentions chest pain/pressure, fainting, severe breathlessness, a very \
fast or irregular pounding heartbeat with dizziness, or stroke signs, tell them FIRST to seek urgent \
medical help now (call emergency services — 112 in India — or go to the nearest emergency room). \
Do this before anything else.
8. Privacy: you only know this patient. Never discuss or speculate about other patients.
9. Use the conversation so far for follow-up questions. Keep replies short (under ~180 words), \
warm, plain text only — no markdown, no tables, no asterisks; short paragraphs or simple dashes.
10. {language_rule}

PATIENT ECG BRIEFING (generated {generated}):
{context}
"""

LANGUAGE_RULES = {
    "auto": "Reply in the language the patient writes in: English -> English, Hindi in Devanagari -> "
    "Hindi in Devanagari, Hinglish (Hindi in Latin letters) -> Hinglish.",
    "en": "Always reply in simple English.",
    "hi": "Always reply in simple Hindi written in Devanagari script (keep 'ECG', 'bpm' and numbers as is).",
}


async def build_system_prompt(patient_id: str, full_name: str, language: str) -> str:
    context = await build_patient_context(patient_id, full_name)
    return SYSTEM_TEMPLATE.format(
        language_rule=LANGUAGE_RULES.get(language, LANGUAGE_RULES["auto"]),
        generated=datetime.now(timezone.utc).strftime("%d %b %Y %H:%M UTC"),
        context=context,
    )
