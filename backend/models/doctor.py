"""Doctor ↔ patient assignment models."""

from datetime import datetime, timezone
from uuid import uuid4

from pydantic import BaseModel, EmailStr, Field

from models.ecg import RecordingSummary
from models.users import UserPublic


class Assignment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    doctor_id: str
    patient_id: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    note: str | None = None


class AssignmentCreate(BaseModel):
    patient_email: EmailStr
    note: str | None = None


class PatientSummary(BaseModel):
    patient: UserPublic
    assignment_id: str
    recording_count: int
    latest_recording: RecordingSummary | None = None


class DoctorPatientDetail(BaseModel):
    patient: UserPublic
    assignment_id: str
    recordings: list[RecordingSummary]
