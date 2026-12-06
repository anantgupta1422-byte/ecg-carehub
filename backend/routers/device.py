"""Device routes — /api/device/*.

- POST /ingest      the endpoint the real ESP32 + AD8232 wearable POSTs to (X-Device-Key auth).
- GET  /setup-info  connection details (endpoint, device key, patient_id) for the logged-in
                    patient's Connect-Device panel — gated behind the patient's session.
- POST /test-packet demo path: pushes ONE server-generated packet through the exact same
                    pipeline a real device uses, so the Connect-Device flow can be verified
                    before the hardware is wired. Labelled as a demo in the UI and in notes.
"""

import os
import random
import secrets
from datetime import datetime
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field

from lib.ecg_synth import synthesize_session
from lib.recordings import upsert_recording
from lib.security import require_patient
from models.ecg import RecordingSummary
from models.users import User

router = APIRouter(prefix="/device")


class DeviceIngestPayload(BaseModel):
    device_id: str = Field(min_length=1, max_length=64)
    patient_id: str = Field(min_length=1)
    msg_id: str | None = Field(default=None, max_length=64)  # idempotency key
    duration_seconds: float
    avg_bpm: float
    min_bpm: float
    max_bpm: float
    quality: str
    waveform: list[float]
    recorded_at: datetime | None = None


@router.post("/ingest", response_model=RecordingSummary, status_code=201)
async def ingest(
    payload: DeviceIngestPayload,
    x_device_key: str | None = Header(default=None, alias="X-Device-Key"),
) -> RecordingSummary:
    expected = os.environ.get("ECG_DEVICE_KEY", "")
    if not expected or not x_device_key or not secrets.compare_digest(x_device_key, expected):
        raise HTTPException(status_code=401, detail="Invalid or missing device key")
    summary, _ = await upsert_recording(
        patient_id=payload.patient_id,
        client_recording_id=payload.msg_id,
        duration_seconds=payload.duration_seconds,
        avg_bpm=payload.avg_bpm,
        min_bpm=payload.min_bpm,
        max_bpm=payload.max_bpm,
        quality=payload.quality,
        waveform=payload.waveform,
        source="device",
        device_id=payload.device_id,
        recorded_at=payload.recorded_at,
    )
    return summary


class DeviceSetupInfo(BaseModel):
    """Connection details shown in the patient's Connect-Device panel."""

    endpoint: str
    method: str = "POST"
    header_name: str = "X-Device-Key"
    device_key: str
    patient_id: str
    sample_rate_hz: int = 250
    duration_seconds: int = 15


@router.get("/setup-info", response_model=DeviceSetupInfo)
async def setup_info(user: User = Depends(require_patient)) -> DeviceSetupInfo:
    expected = os.environ.get("ECG_DEVICE_KEY", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Device ingest is not configured (ECG_DEVICE_KEY missing)")
    return DeviceSetupInfo(endpoint="/api/device/ingest", device_key=expected, patient_id=user.id)


class TestPacketRequest(BaseModel):
    base_bpm: float | None = Field(default=None, ge=45, le=130)


@router.post("/test-packet", response_model=RecordingSummary, status_code=201)
async def test_packet(
    payload: TestPacketRequest | None = None, user: User = Depends(require_patient)
) -> RecordingSummary:
    """One server-generated packet through the real hardware pipeline (demo/verification)."""
    body = payload or TestPacketRequest()
    quality = random.choice(("excellent", "good", "artifact_noise"))
    base = body.base_bpm if body.base_bpm is not None else random.uniform(55, 100)
    wave, avg, lo, hi = synthesize_session(base, quality)
    summary, _ = await upsert_recording(
        patient_id=user.id,
        client_recording_id=f"device-demo-{uuid4()}",
        duration_seconds=15.0,
        avg_bpm=avg,
        min_bpm=lo,
        max_bpm=hi,
        quality=quality,
        waveform=wave,
        source="device",
        device_id="esp32-demo",
        notes="Demo packet sent from the Connect-Device panel (server-generated through the real hardware pipeline)",
    )
    return summary
