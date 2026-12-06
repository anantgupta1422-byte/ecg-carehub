"""Password hashing + httpOnly cookie sessions.

Sessions live in the `sessions` collection (TTL-indexed on expires_at); the token
never reaches JavaScript — the cookie rides same-origin fetches automatically.
"""

import os
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request, Response
from passlib.context import CryptContext

from lib.db import db
from models.ecg import ensure_utc
from models.users import User

pwd_ctx = CryptContext(schemes=["pbkdf2_sha256"], pbkdf2_sha256__default_rounds=24_000)

COOKIE_NAME = "ecg_session"
SESSION_TTL_DAYS = int(os.environ.get("SESSION_TTL_DAYS", "7"))


def hash_password(password: str) -> str:
    return pwd_ctx.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return pwd_ctx.verify(password, hashed)
    except Exception:
        return False


def user_from_doc(doc: dict) -> User:
    doc = dict(doc)
    doc["created_at"] = ensure_utc(doc.get("created_at")) or datetime.now(timezone.utc)
    return User(**doc)


async def create_session(user_id: str) -> str:
    token = secrets.token_hex(32)
    now = datetime.now(timezone.utc)
    await db.sessions.insert_one(
        {
            "token": token,
            "user_id": user_id,
            "created_at": now,
            "expires_at": now + timedelta(days=SESSION_TTL_DAYS),
        }
    )
    return token


async def destroy_session(token: str) -> None:
    await db.sessions.delete_one({"token": token})


async def _user_for_token(token: str | None) -> User | None:
    if not token:
        return None
    sess = await db.sessions.find_one({"token": token})
    if not sess:
        return None
    expires = ensure_utc(sess.get("expires_at"))
    if expires is None or expires < datetime.now(timezone.utc):
        await db.sessions.delete_one({"token": token})
        return None
    doc = await db.users.find_one({"id": sess["user_id"]})
    return user_from_doc(doc) if doc else None


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=SESSION_TTL_DAYS * 86400,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=COOKIE_NAME, path="/")


async def get_current_user(request: Request) -> User:
    user = await _user_for_token(request.cookies.get(COOKIE_NAME))
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


async def require_patient(user: User = Depends(get_current_user)) -> User:
    if user.role != "patient":
        raise HTTPException(status_code=403, detail="Patient role required")
    return user


async def require_doctor(user: User = Depends(get_current_user)) -> User:
    if user.role != "doctor":
        raise HTTPException(status_code=403, detail="Doctor role required")
    return user


async def require_patient_access(patient_id: str, user: User) -> None:
    """Role-based record access: a patient only ever their own records; a doctor
    only patients assigned to them. Raises 403 otherwise."""
    if user.role == "patient":
        if user.id != patient_id:
            raise HTTPException(status_code=403, detail="You can only access your own records")
        return
    if user.role == "doctor":
        link = await db.assignments.find_one({"doctor_id": user.id, "patient_id": patient_id})
        if not link:
            raise HTTPException(status_code=403, detail="Patient not assigned to you")
        return
    raise HTTPException(status_code=403, detail="Unknown role")
