import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import apply_db_security_context, get_db
from app.core.security import decode_access_token
from app.models.entities import User, UserRole, UserSession

settings = get_settings()
bearer_scheme = HTTPBearer(auto_error=False)

# In-memory sliding window rate limiter for auth endpoints (pluggable to Redis in multi-node cluster)
_auth_attempts: dict[str, deque[float]] = defaultdict(deque)


def check_auth_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    now = time.monotonic()
    window = 60.0
    q = _auth_attempts[client_ip]
    while q and (now - q[0]) > window:
        q.popleft()
    if len(q) >= settings.AUTH_RATE_LIMIT_PER_MINUTE:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a minute before retrying.",
        )
    q.append(now)


@dataclass(frozen=True)
class PrincipalContext:
    """
    Security-extensible Principal Context injected into every protected endpoint.
    Future security layers (PKI DN, MFA assurance level, clearance tier, unit MAC)
    attach here without altering downstream service signatures.
    """

    user_id: str
    username: str
    full_name: str
    role: UserRole
    admin_scope_id: str | None  # For ADMIN -> own user_id; for USER -> created_by_admin_id; for SUPER_ADMIN -> None
    session_id: str

    @property
    def is_super_admin(self) -> bool:
        return self.role == UserRole.SUPER_ADMIN

    @property
    def is_admin(self) -> bool:
        return self.role == UserRole.ADMIN

    @property
    def is_user(self) -> bool:
        return self.role == UserRole.USER


def get_current_principal(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> PrincipalContext:
    token: str | None = None
    if credentials and credentials.scheme.lower() == "bearer":
        token = credentials.credentials

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )

    try:
        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Access token has expired.",
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )

    if payload.get("typ") != "access":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type.")

    user_id = payload.get("sub")
    session_id = payload.get("sid")
    if not user_id or not session_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token claims.")

    # Verify active user and unrevoked session (supports immediate session kill/lockout)
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is inactive or unavailable.")

    session_row = db.get(UserSession, session_id)
    now_utc = datetime.now(timezone.utc)
    if not session_row or session_row.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been revoked.")

    exp_utc = session_row.expires_at
    if exp_utc.tzinfo is None:
        exp_utc = exp_utc.replace(tzinfo=timezone.utc)
    if exp_utc <= now_utc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired.")

    role_enum = UserRole(user.role)
    if role_enum == UserRole.ADMIN:
        admin_scope_id = user.id
    elif role_enum == UserRole.USER:
        admin_scope_id = user.created_by_admin_id
    else:
        admin_scope_id = None

    apply_db_security_context(db, user.id, role_enum.value, admin_scope_id)

    return PrincipalContext(
        user_id=user.id,
        username=user.username,
        full_name=user.full_name,
        role=role_enum,
        admin_scope_id=admin_scope_id,
        session_id=session_id,
    )


def require_roles(*allowed_roles: UserRole) -> Callable[[PrincipalContext], PrincipalContext]:
    def _checker(principal: PrincipalContext = Depends(get_current_principal)) -> PrincipalContext:
        if principal.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this operation.",
            )
        return principal

    return _checker
