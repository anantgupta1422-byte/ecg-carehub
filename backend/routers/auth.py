"""Auth routes — /api/auth/*: register, login, logout, me."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from lib.db import db
from lib.security import (
    clear_session_cookie,
    create_session,
    destroy_session,
    get_current_user,
    hash_password,
    set_session_cookie,
    user_from_doc,
    verify_password,
)
from models.users import LoginRequest, User, UserCreate, UserPublic

router = APIRouter(prefix="/auth")


def to_public(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        created_at=user.created_at,
    )


@router.post("/register", response_model=UserPublic, status_code=201)
async def register(payload: UserCreate, response: Response) -> UserPublic:
    email = payload.email.lower()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        role=payload.role,
        hashed_password=hash_password(payload.password),
    )
    await db.users.insert_one(user.model_dump())
    set_session_cookie(response, await create_session(user.id))
    return to_public(user)


@router.post("/login", response_model=UserPublic)
async def login(payload: LoginRequest, response: Response) -> UserPublic:
    doc = await db.users.find_one({"email": payload.email.lower()})
    if not doc or not verify_password(payload.password, doc["hashed_password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    user = user_from_doc(doc)
    set_session_cookie(response, await create_session(user.id))
    return to_public(user)


@router.post("/logout")
async def logout(request: Request, response: Response) -> dict:
    token = request.cookies.get("ecg_session")
    if token:
        await destroy_session(token)
    clear_session_cookie(response)
    return {"ok": True}


class LogoutResponse(BaseModel):
    ok: bool


@router.get("/me", response_model=UserPublic)
async def me(user: User = Depends(get_current_user)) -> UserPublic:
    return to_public(user)
