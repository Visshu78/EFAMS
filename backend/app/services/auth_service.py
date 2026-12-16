from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import PrincipalContext
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.models.entities import User, UserRole, UserSession
from app.schemas.api_schemas import AuthTokensOut, UserSummaryOut
from app.services.activity_service import log_activity

settings = get_settings()


def serialize_user_summary(db: Session, user: User) -> UserSummaryOut:
    owning_admin_name: Optional[str] = None
    if user.created_by_admin_id:
        admin_obj = db.get(User, user.created_by_admin_id)
        if admin_obj:
            owning_admin_name = admin_obj.full_name
    return UserSummaryOut(
        id=user.id,
        username=user.username,
        full_name=user.full_name,
        email=user.email,
        contact_info=user.contact_info,
        unit_designation=user.unit_designation,
        role=user.role,
        created_by_admin_id=user.created_by_admin_id,
        parent_user_id=user.parent_user_id,
        owning_admin_name=owning_admin_name,
        is_active=user.is_active,
        must_change_password=bool(user.must_change_password),
        created_at=user.created_at,
        updated_at=user.updated_at,
    )


def _resolve_admin_scope(user: User) -> Optional[str]:
    if user.role == UserRole.ADMIN.value:
        return user.id
    if user.role == UserRole.USER.value:
        return user.created_by_admin_id
    return None


def authenticate_user(
    db: Session,
    *,
    username: str,
    password: str,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
) -> AuthTokensOut:
    normalized = username.strip()
    user = db.scalar(select(User).where(User.username == normalized))

    if not user or not verify_password(password, user.password_hash):
        log_activity(
            db,
            actor_id=user.id if user else None,
            actor_role=user.role if user else None,
            admin_scope_id=_resolve_admin_scope(user) if user else None,
            action="AUTH_LOGIN_FAILED",
            entity_type="User",
            entity_id=user.id if user else None,
            ip_address=ip_address,
            metadata_json={"attempted_username": normalized},
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been deactivated. Contact your administrator.",
        )

    # Also verify owning admin is active if user is USER
    if user.role == UserRole.USER.value and user.created_by_admin_id:
        owning_admin = db.get(User, user.created_by_admin_id)
        if owning_admin and not owning_admin.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your formation administrator account is currently inactive.",
            )

    raw_refresh, refresh_hash = generate_refresh_token()
    now = datetime.now(timezone.utc)
    session_row = UserSession(
        user_id=user.id,
        refresh_token_hash=refresh_hash,
        ip_address=ip_address,
        user_agent=(user_agent or "")[:250],
        expires_at=now + timedelta(days=settings.REFRESH_SESSION_EXPIRE_DAYS),
    )
    db.add(session_row)
    db.flush()

    admin_scope = _resolve_admin_scope(user)
    access_token, access_exp = create_access_token(
        user_id=user.id,
        username=user.username,
        role=user.role,
        admin_scope_id=admin_scope,
        session_id=session_row.id,
    )

    log_activity(
        db,
        actor_id=user.id,
        actor_role=user.role,
        admin_scope_id=admin_scope,
        action="AUTH_LOGIN_SUCCESS",
        entity_type="UserSession",
        entity_id=session_row.id,
        ip_address=ip_address,
        metadata_json={"username": user.username},
    )
    db.commit()

    return AuthTokensOut(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_at=access_exp,
        user=serialize_user_summary(db, user),
    )


def rotate_refresh_session(
    db: Session,
    *,
    raw_refresh_token: str,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
) -> AuthTokensOut:
    token_hash = hash_refresh_token(raw_refresh_token)
    session_row = db.scalar(select(UserSession).where(UserSession.refresh_token_hash == token_hash))
    now = datetime.now(timezone.utc)

    if not session_row or session_row.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or revoked refresh session.")

    exp = session_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh session expired.")

    user = db.get(User, session_row.user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account inactive.")

    # Rotate refresh token hash in-place on session
    new_raw_refresh, new_hash = generate_refresh_token()
    session_row.refresh_token_hash = new_hash
    session_row.expires_at = now + timedelta(days=settings.REFRESH_SESSION_EXPIRE_DAYS)
    if ip_address:
        session_row.ip_address = ip_address
    if user_agent:
        session_row.user_agent = user_agent[:250]

    admin_scope = _resolve_admin_scope(user)
    access_token, access_exp = create_access_token(
        user_id=user.id,
        username=user.username,
        role=user.role,
        admin_scope_id=admin_scope,
        session_id=session_row.id,
    )
    db.commit()

    return AuthTokensOut(
        access_token=access_token,
        refresh_token=new_raw_refresh,
        expires_at=access_exp,
        user=serialize_user_summary(db, user),
    )


def revoke_session(db: Session, principal: PrincipalContext, session_id: Optional[str] = None) -> None:
    target_id = session_id or principal.session_id
    session_row = db.get(UserSession, target_id)
    if not session_row or session_row.user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    session_row.revoked_at = datetime.now(timezone.utc)
    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.admin_scope_id,
        action="AUTH_LOGOUT",
        entity_type="UserSession",
        entity_id=target_id,
    )
    db.commit()


def change_own_password(
    db: Session,
    principal: PrincipalContext,
    *,
    current_password: str,
    new_password: str,
) -> None:
    user = db.get(User, principal.user_id)
    if not user or not verify_password(current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    user.password_hash = hash_password(new_password)
    user.must_change_password = False

    # Revoke all OTHER sessions for security hygiene
    other_sessions = db.scalars(
        select(UserSession).where(
            UserSession.user_id == user.id,
            UserSession.id != principal.session_id,
            UserSession.revoked_at.is_(None),
        )
    ).all()
    now = datetime.now(timezone.utc)
    for s in other_sessions:
        s.revoked_at = now

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.admin_scope_id,
        action="PASSWORD_CHANGED",
        entity_type="User",
        entity_id=user.id,
    )
    db.commit()
