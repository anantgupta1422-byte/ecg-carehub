"""Copilot chat models — one conversation per patient (privacy boundary = patient_id)."""

from datetime import datetime, timezone
from uuid import uuid4

from pydantic import BaseModel, Field


class ChatMessage(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    patient_id: str
    role: str  # "user" | "assistant"
    content: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    language: str = Field(default="auto", pattern="^(auto|en|hi)$")
