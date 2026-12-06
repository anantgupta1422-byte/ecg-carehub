"""ECG recording Pydantic models + doc helpers."""

from datetime import datetime, timezone
from uuid import uuid4

from pydantic import BaseModel, Field

QUALITIES = ("excellent", "good", "artifact_noise")
SOURCES = ("simulated", "device")

BPM_MIN = 20
BPM_MAX = 250
DURATION_MAX_S = 300
WAVEFORM_MAX_SAMPLES = 40_000


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime | None) -> datetime | None:
    """Motor hands naive datetimes back — normalise to aware UTC on read/write."""
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


class EcgRecording(BaseModel):
    """Full recording — the wire shape of GET /recordings/{id}."""

    id: str = Field(default_factory=lambda: str(uuid4()))
    patient_id: str
    client_recording_id: str | None = None
    recorded_at: datetime = Field(default_factory=utc_now)
    duration_seconds: float = Field(gt=0, le=DURATION_MAX_S)
    avg_bpm: float = Field(ge=BPM_MIN, le=BPM_MAX)
    min_bpm: float = Field(ge=BPM_MIN, le=BPM_MAX)
    max_bpm: float = Field(ge=BPM_MIN, le=BPM_MAX)
    quality: str
    source: str = "simulated"
    device_id: str | None = None
    notes: str | None = None
    waveform: list[float] = Field(default_factory=list)
    # measured from the waveform at save time (lib/ecg_metrics.py)
    rhythm: str | None = None  # "regular" | "irregular" | "undetermined"
    rr_mean_ms: float | None = None
    rr_sd_ms: float | None = None
    quality_score: float | None = None
    r_peaks: int | None = None


class RecordingSummary(BaseModel):
    """List/trend shape — waveform omitted, sample count instead."""

    id: str
    patient_id: str
    recorded_at: datetime
    duration_seconds: float
    avg_bpm: float
    min_bpm: float
    max_bpm: float
    quality: str
    source: str
    device_id: str | None = None
    sample_count: int
    rhythm: str | None = None
    rr_mean_ms: float | None = None
    rr_sd_ms: float | None = None
    quality_score: float | None = None


class RecordingSaveResult(BaseModel):
    recording: RecordingSummary
    duplicate: bool


def to_summary(doc: dict) -> RecordingSummary:
    return RecordingSummary(
        id=doc["id"],
        patient_id=doc["patient_id"],
        recorded_at=ensure_utc(doc.get("recorded_at")) or utc_now(),
        duration_seconds=doc["duration_seconds"],
        avg_bpm=doc["avg_bpm"],
        min_bpm=doc["min_bpm"],
        max_bpm=doc["max_bpm"],
        quality=doc["quality"],
        source=doc.get("source", "simulated"),
        device_id=doc.get("device_id"),
        sample_count=doc["sample_count"] if "sample_count" in doc else len(doc.get("waveform") or []),
        rhythm=doc.get("rhythm"),
        rr_mean_ms=doc.get("rr_mean_ms"),
        rr_sd_ms=doc.get("rr_sd_ms"),
        quality_score=doc.get("quality_score"),
    )
