"""Shared recording persistence — used by the patient capture route and device ingest.

Duplicate-safe upsert: callers pass a `client_recording_id` (uuid generated when a
capture STARTS); a retry/refresh re-saves as a no-op returning the existing record.
"""

from datetime import datetime, timezone

from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError

from lib.db import db
from lib.ecg_metrics import compute_metrics
from models.ecg import (
    BPM_MAX,
    BPM_MIN,
    DURATION_MAX_S,
    QUALITIES,
    WAVEFORM_MAX_SAMPLES,
    EcgRecording,
    RecordingSummary,
    ensure_utc,
    to_summary,
)


async def upsert_recording(
    patient_id: str,
    client_recording_id: str | None,
    duration_seconds: float,
    avg_bpm: float,
    min_bpm: float,
    max_bpm: float,
    quality: str,
    waveform: list[float],
    source: str,
    device_id: str | None = None,
    notes: str | None = None,
    recorded_at: datetime | None = None,
) -> tuple[RecordingSummary, bool]:
    if quality not in QUALITIES:
        raise HTTPException(status_code=422, detail=f"quality must be one of {QUALITIES}")
    for name, bpm in (("avg_bpm", avg_bpm), ("min_bpm", min_bpm), ("max_bpm", max_bpm)):
        if not BPM_MIN <= bpm <= BPM_MAX:
            raise HTTPException(status_code=422, detail=f"{name} out of range ({BPM_MIN}-{BPM_MAX})")
    if not 0 < duration_seconds <= DURATION_MAX_S:
        raise HTTPException(status_code=422, detail=f"duration_seconds must be 1-{DURATION_MAX_S}")
    if len(waveform) > WAVEFORM_MAX_SAMPLES:
        raise HTTPException(status_code=422, detail="waveform too large")
    if min_bpm > max_bpm:
        raise HTTPException(status_code=422, detail="min_bpm cannot exceed max_bpm")

    if client_recording_id:
        existing = await db.recordings.find_one(
            {"patient_id": patient_id, "client_recording_id": client_recording_id}
        )
        if existing:
            return to_summary(existing), True

    recorded = ensure_utc(recorded_at) or datetime.now(timezone.utc)
    rounded = [round(v, 4) for v in waveform]
    recording = EcgRecording(
        patient_id=patient_id,
        client_recording_id=client_recording_id,
        recorded_at=recorded,
        duration_seconds=duration_seconds,
        avg_bpm=avg_bpm,
        min_bpm=min_bpm,
        max_bpm=max_bpm,
        quality=quality,
        source=source,
        device_id=device_id,
        notes=notes,
        waveform=rounded,
        **compute_metrics(rounded, quality),
    )
    try:
        await db.recordings.insert_one(recording.model_dump())
    except DuplicateKeyError:
        doc = await db.recordings.find_one(
            {"patient_id": patient_id, "client_recording_id": client_recording_id}
        )
        if doc:
            return to_summary(doc), True
        raise
    return to_summary(recording.model_dump()), False


async def backfill_metrics(patient_id: str) -> int:
    """Compute waveform measurements for this patient's older recordings that lack them."""
    count = 0
    async for doc in db.recordings.find(
        {"patient_id": patient_id, "rhythm": {"$exists": False}}, {"id": 1, "waveform": 1, "quality": 1}
    ):
        metrics = compute_metrics(doc.get("waveform") or [], doc["quality"])
        await db.recordings.update_one({"id": doc["id"]}, {"$set": metrics})
        count += 1
    return count
