"""Cardio Copilot chat — /api/chat/*.

- GET    /chat/messages                 patient's own conversation
- POST   /chat/stream                   patient sends a message → SSE token stream
- DELETE /chat/messages                 patient clears their conversation
- GET    /chat/patients/{id}/messages   assigned doctor reads it (read-only)

The patient is ALWAYS taken from the session (never from the request body), so a
patient can only ever chat about — and read — their own records.
"""

import json
import logging
import os

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from emergentintegrations.llm.chat import LlmChat, StreamDone, TextDelta, UserMessage

from lib.db import db
from lib.ecg_context import build_system_prompt
from lib.security import require_patient, require_patient_access, get_current_user
from models.chat import ChatMessage, ChatRequest
from models.ecg import ensure_utc
from models.users import User

router = APIRouter(prefix="/chat")
logger = logging.getLogger(__name__)

MODEL_PROVIDER = "anthropic"
MODEL_NAME = "claude-sonnet-5-5"
HISTORY_TURNS = 20  # messages replayed to the model for follow-up context


ACTIVE = {"archived": {"$ne": True}}  # soft-deleted messages are hidden, never removed


def _to_model(doc: dict) -> ChatMessage:
    doc = {k: v for k, v in doc.items() if k in ChatMessage.model_fields}
    doc["created_at"] = ensure_utc(doc.get("created_at"))
    return ChatMessage(**doc)


async def _messages_for(patient_id: str, limit: int = 200) -> list[ChatMessage]:
    docs = (
        await db.chat_messages.find({"patient_id": patient_id, **ACTIVE})
        .sort("created_at", 1)
        .to_list(limit)
    )
    return [_to_model(d) for d in docs]


@router.get("/messages", response_model=list[ChatMessage])
async def my_messages(user: User = Depends(require_patient)) -> list[ChatMessage]:
    return await _messages_for(user.id)


@router.delete("/messages")
async def clear_messages(user: User = Depends(require_patient)) -> dict:
    """Soft-clear: archive this patient's active messages (explicit user action only)."""
    result = await db.chat_messages.update_many(
        {"patient_id": user.id, **ACTIVE}, {"$set": {"archived": True}}
    )
    return {"ok": True, "cleared": result.modified_count}


@router.get("/patients/{patient_id}/messages", response_model=list[ChatMessage])
async def patient_messages(patient_id: str, user: User = Depends(get_current_user)) -> list[ChatMessage]:
    if user.role != "doctor":
        raise HTTPException(status_code=403, detail="Doctor role required")
    await require_patient_access(patient_id, user)
    return await _messages_for(patient_id)


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, default=str)}\n\n"


@router.post("/stream")
async def stream_chat(payload: ChatRequest, user: User = Depends(require_patient)) -> StreamingResponse:
    api_key = os.environ.get("EMERGENT_LLM_KEY", "")
    if not api_key:
        raise HTTPException(status_code=503, detail="AI copilot is not configured")

    text = payload.message.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")

    # Prior turns BEFORE saving the new message (replayed as model history).
    prior = (
        await db.chat_messages.find({"patient_id": user.id, **ACTIVE})
        .sort("created_at", -1)
        .to_list(HISTORY_TURNS)
    )
    prior.reverse()

    user_msg = ChatMessage(patient_id=user.id, role="user", content=text)
    await db.chat_messages.insert_one(user_msg.model_dump())

    system_prompt = await build_system_prompt(user.id, user.full_name, payload.language)
    initial = [{"role": "system", "content": system_prompt}] + [
        {"role": d["role"], "content": d["content"]} for d in prior
    ]
    chat = LlmChat(
        api_key=api_key,
        session_id=f"copilot-{user.id}",
        system_message=system_prompt,
        initial_messages=initial,
    ).with_model(MODEL_PROVIDER, MODEL_NAME)

    async def events():
        yield _sse({"type": "user", "message": user_msg.model_dump(mode="json")})
        parts: list[str] = []
        try:
            async for ev in chat.stream_message(UserMessage(text=text)):
                if isinstance(ev, TextDelta):
                    parts.append(ev.content)
                    yield _sse({"type": "delta", "content": ev.content})
                elif isinstance(ev, StreamDone):
                    break
        except Exception as exc:  # surface a friendly error; never leak internals
            logger.exception("copilot stream failed for patient %s: %s", user.id, exc)
            yield _sse({"type": "error", "detail": "The AI copilot is unavailable right now — please try again shortly."})
            return
        reply = "".join(parts).strip()
        if not reply:
            yield _sse({"type": "error", "detail": "The AI copilot returned an empty reply — please try again."})
            return
        assistant = ChatMessage(patient_id=user.id, role="assistant", content=reply)
        await db.chat_messages.insert_one(assistant.model_dump())
        yield _sse({"type": "done", "message": assistant.model_dump(mode="json")})

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
