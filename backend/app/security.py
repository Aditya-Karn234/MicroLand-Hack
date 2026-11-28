"""Caregiver Lock: bcrypt-hashed 4-digit PIN -> short-lived JWT for sensitive actions."""

import time
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings

_bearer = HTTPBearer(auto_error=False)

# Simple in-memory brute-force guard for the 4-digit PIN (fine for a single-instance hackathon deploy).
_MAX_ATTEMPTS = 5
_LOCKOUT_SECONDS = 300
_failed: dict[str, list[float]] = {}


def friendly_error(status_code: int, code: str, message: str) -> HTTPException:
    """Every error the UI might read aloud is a calm, plain sentence."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode(), bcrypt.gensalt()).decode()


def verify_pin(pin: str, pin_hash: str) -> bool:
    try:
        return bcrypt.checkpw(pin.encode(), pin_hash.encode())
    except ValueError:
        return False


def check_pin_attempts(user_id: uuid.UUID) -> None:
    key = str(user_id)
    now = time.monotonic()
    recent = [t for t in _failed.get(key, []) if now - t < _LOCKOUT_SECONDS]
    _failed[key] = recent
    if len(recent) >= _MAX_ATTEMPTS:
        raise friendly_error(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "pin_locked",
            "Too many wrong PIN tries. Please wait 5 minutes and try again.",
        )


def record_pin_failure(user_id: uuid.UUID) -> None:
    _failed.setdefault(str(user_id), []).append(time.monotonic())


def clear_pin_failures(user_id: uuid.UUID) -> None:
    _failed.pop(str(user_id), None)


def create_caregiver_token(user_id: uuid.UUID) -> tuple[str, datetime]:
    settings = get_settings()
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.caregiver_token_minutes)
    token = jwt.encode(
        {"sub": str(user_id), "scope": "caregiver", "exp": expires},
        settings.jwt_secret,
        algorithm="HS256",
    )
    return token, expires


def caregiver_user_id(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> uuid.UUID:
    """Dependency: valid Caregiver Lock token required. Returns the unlocked user's id."""
    locked = friendly_error(
        status.HTTP_401_UNAUTHORIZED,
        "caregiver_lock",
        "This needs the Caregiver Lock. Please unlock with fingerprint or PIN.",
    )
    if creds is None:
        raise locked
    try:
        payload = jwt.decode(creds.credentials, get_settings().jwt_secret, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise locked from None
    if payload.get("scope") != "caregiver":
        raise locked
    return uuid.UUID(payload["sub"])


def ensure_same_user(token_user_id: uuid.UUID, resource_user_id: uuid.UUID) -> None:
    if token_user_id != resource_user_id:
        raise friendly_error(status.HTTP_403_FORBIDDEN, "wrong_user", "This Caregiver Lock is for a different person.")
