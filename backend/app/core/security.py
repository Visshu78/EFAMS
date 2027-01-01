import hashlib
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError

from app.core.config import get_settings

settings = get_settings()

# Argon2id password hasher (OWASP / defence-grade default parameters)
_pwd_hasher = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)


def hash_password(plain_password: str) -> str:
    return _pwd_hasher.hash(plain_password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _pwd_hasher.verify(password_hash, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def validate_password_complexity(plain_password: str) -> None:
    """
    Enforces strict defence-grade password policy:
    - Minimum length (default 10 chars)
    - At least 1 uppercase letter, 1 lowercase letter, 1 digit, and 1 special character
    """
    min_len = settings.PASSWORD_MIN_LENGTH
    missing: List[str] = []
    if len(plain_password or "") < min_len:
        missing.append(f"at least {min_len} characters")
    if not re.search(r"[A-Z]", plain_password or ""):
        missing.append("1 uppercase letter")
    if not re.search(r"[a-z]", plain_password or ""):
        missing.append("1 lowercase letter")
    if not re.search(r"\d", plain_password or ""):
        missing.append("1 number")
    if not re.search(r"[^A-Za-z0-9]", plain_password or ""):
        missing.append("1 special character")
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Password does not meet complexity policy: requires {', '.join(missing)}.",
        )


def ensure_password_not_reused(
    plain_password: str,
    current_hash: Optional[str],
    history_hashes: Optional[List[str]],
) -> None:
    """Blocks reusing the current password or any of the last N (default 3) previous passwords."""
    limit = max(1, settings.PASSWORD_HISTORY_COUNT)
    recent_hashes: List[str] = []
    if current_hash:
        recent_hashes.append(current_hash)
    for h in (history_hashes or [])[-limit:]:
        if h and h not in recent_hashes:
            recent_hashes.append(h)

    for old_h in recent_hashes:
        if verify_password(plain_password, old_h):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Password cannot match your current password or any of your last {limit} passwords.",
            )


def push_password_history(history_hashes: Optional[List[str]], old_hash: Optional[str]) -> List[str]:
    limit = max(1, settings.PASSWORD_HISTORY_COUNT)
    hist = list(history_hashes or [])
    if old_hash:
        hist.append(old_hash)
    return hist[-limit:]


def create_access_token(
    *,
    user_id: str,
    username: str,
    role: str,
    admin_scope_id: str | None,
    session_id: str,
    clearance_meta: Dict[str, Any] | None = None,
) -> tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": user_id,
        "usr": username,
        "role": role,
        "scope": admin_scope_id,
        "sid": session_id,
        "clr": clearance_meta or {},
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "typ": "access",
    }
    token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return token, expires_at


def decode_access_token(token: str) -> Dict[str, Any]:
    return jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])


def generate_refresh_token() -> tuple[str, str]:
    """Returns (raw_token, sha256_hash) so raw refresh tokens are never stored in plaintext."""
    raw = secrets.token_urlsafe(48)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return raw, digest


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def compute_submission_integrity_hash(
    *,
    feedback_form_id: str,
    equipment_item_id: str,
    submitted_by: str,
    template_version_id: str,
    response_json: Dict[str, Any],
    submitted_at_iso: str,
) -> str:
    """
    Computes deterministic SHA-256 integrity seal over canonical submission payload.
    Supports future PKI / HSM counter-signing without changing submission storage format.
    """
    canonical = json.dumps(
        {
            "feedback_form_id": feedback_form_id,
            "equipment_item_id": equipment_item_id,
            "submitted_by": submitted_by,
            "template_version_id": template_version_id,
            "submitted_at": submitted_at_iso,
            "response": response_json,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()
