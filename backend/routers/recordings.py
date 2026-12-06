"""Patient ECG recording routes — /api/recordings/*."""

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from lib.recordings import upsert_recording
from lib.security import get_current_user, require_patient, require_patient_access
from lib.db import db
from models.ecg import EcgRecording, RecordingSaveResult, RecordingSummary, ensure_utc, to_summary
from models.users import User

router = APIRouter(prefix="/recordings")


class RecordingCreate(BaseModel):
    client_recording_id: str = Field(min_length=8, max_length=64)
    duration_seconds: float
    avg_bpm: float
    min_bpm: float
    max_bpm: float
    quality: str
    waveform: list[float]
    notes: str | None = None


@router.post("/capture", response_model=RecordingSaveResult, status_code=201)
async def capture_recording(
    payload: RecordingCreate, response: Response, user: User = Depends(require_patient)
) -> RecordingSaveResult:
    """Save the patient's own 15-second capture. Idempotent per client_recording_id:
    a refresh/double-save returns the existing record (duplicate=true, HTTP 200)."""
    summary, duplicate = await upsert_recording(
        patient_id=user.id,
        client_recording_id=payload.client_recording_id,
        duration_seconds=payload.duration_seconds,
        avg_bpm=payload.avg_bpm,
        min_bpm=payload.min_bpm,
        max_bpm=payload.max_bpm,
        quality=payload.quality,
        waveform=payload.waveform,
        source="simulated",
        notes=payload.notes,
    )
    if duplicate:
        response.status_code = 200
    return RecordingSaveResult(recording=summary, duplicate=duplicate)


@router.get("/mine", response_model=list[RecordingSummary])
async def my_recordings(user: User = Depends(require_patient)) -> list[RecordingSummary]:
    docs = await db.recordings.find({"patient_id": user.id}).sort("recorded_at", -1).to_list(200)
    return [to_summary(d) for d in docs]


@router.get("/{recording_id}", response_model=EcgRecording)
async def get_recording(recording_id: str, user: User = Depends(get_current_user)) -> EcgRecording:
    doc = await db.recordings.find_one({"id": recording_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Recording not found")
    await require_patient_access(doc["patient_id"], user)
    doc = dict(doc)
    doc["recorded_at"] = ensure_utc(doc.get("recorded_at"))
    return EcgRecording(**doc)
