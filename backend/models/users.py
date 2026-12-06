"""User & auth Pydantic models."""

from datetime import datetime, timezone
from uuid import uuid4

from pydantic import BaseModel, EmailStr, Field


class User(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid4()))
    email: str
    full_name: str
    role: str = "patient"  # "patient" | "doctor" (pattern-validated on create)
    hashed_password: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserPublic(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    created_at: datetime


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    full_name: str = Field(min_length=1, max_length=120)
    role: str = Field(default="patient", pattern="^(patient|doctor)$")


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
