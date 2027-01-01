from datetime import datetime, timezone
import secrets
import string
from typing import Any, Optional
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.core.security import hash_password, push_password_history, validate_password_complexity
from app.models.entities import (
    Distribution,
    EquipmentCategory,
    EquipmentItem,
    FeedbackForm,
    FeedbackFormStatus,
    FeedbackSubmission,
    PasswordResetRequest,
    PasswordResetStatus,
    User,
    UserRole,
    UserSession,
)
from app.schemas.api_schemas import CreateAccountRequest, UpdateAccountRequest
from app.services.activity_service import log_activity


def _ensure_unique_username_email(
    db: Session, username: Optional[str], email: Optional[str], exclude_user_id: Optional[str] = None
) -> None:
    if username:
        q = select(User).where(func.lower(User.username) == username.strip().lower())
        if exclude_user_id:
            q = q.where(User.id != exclude_user_id)
        if db.scalar(q):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Username '{username}' is already taken.")
    if email:
        q = select(User).where(func.lower(User.email) == email.strip().lower())
        if exclude_user_id:
            q = q.where(User.id != exclude_user_id)
        if db.scalar(q):
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Email '{email}' is already registered.")


# =========================================================
# SUPER ADMIN -> ADMIN MANAGEMENT
# =========================================================

def list_admins_with_stats(db: Session, search: Optional[str] = None) -> list[dict[str, Any]]:
    stmt = select(User).where(User.role == UserRole.ADMIN.value).order_by(User.created_at.desc())
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where((User.full_name.ilike(term)) | (User.username.ilike(term)) | (User.unit_designation.ilike(term)))
    admins = db.scalars(stmt).all()

    results = []
    for adm in admins:
        user_count = db.scalar(
            select(func.count(User.id)).where(User.created_by_admin_id == adm.id, User.role == UserRole.USER.value)
        ) or 0
        dist_count = db.scalar(select(func.count(Distribution.id)).where(Distribution.admin_id == adm.id)) or 0
        total_forms = db.scalar(select(func.count(FeedbackForm.id)).where(FeedbackForm.admin_id == adm.id)) or 0
        submitted_forms = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.admin_id == adm.id, FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value
                )
            )
            or 0
        )
        cat_count = db.scalar(select(func.count(EquipmentCategory.id)).where(EquipmentCategory.admin_id == adm.id)) or 0
        completion_pct = round((submitted_forms / total_forms) * 100, 1) if total_forms > 0 else 0.0

        results.append(
            {
                "id": adm.id,
                "username": adm.username,
                "full_name": adm.full_name,
                "email": adm.email,
                "contact_info": adm.contact_info,
                "unit_designation": adm.unit_designation,
                "is_active": adm.is_active,
                "created_at": adm.created_at,
                "updated_at": adm.updated_at,
                "stats": {
                    "users_count": user_count,
                    "categories_count": cat_count,
                    "distributions_count": dist_count,
                    "total_forms": total_forms,
                    "submitted_forms": submitted_forms,
                    "pending_forms": max(0, total_forms - submitted_forms),
                    "completion_percentage": completion_pct,
                },
            }
        )
    return results


def create_admin_account(db: Session, principal: PrincipalContext, payload: CreateAccountRequest) -> User:
    _ensure_unique_username_email(db, payload.username, payload.email)
    validate_password_complexity(payload.password)
    admin_user = User(
        username=payload.username.strip(),
        full_name=payload.full_name.strip(),
        email=payload.email,
        contact_info=payload.contact_info,
        unit_designation=payload.unit_designation,
        password_hash=hash_password(payload.password),
        password_changed_at=datetime.now(timezone.utc),
        password_history_json=[],
        role=UserRole.ADMIN.value,
        created_by_admin_id=None,
        is_active=payload.is_active,
    )
    db.add(admin_user)
    db.flush()

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=admin_user.id,
        action="ADMIN_CREATED",
        entity_type="User",
        entity_id=admin_user.id,
        metadata_json={"username": admin_user.username, "full_name": admin_user.full_name},
    )
    db.commit()
    db.refresh(admin_user)
    return admin_user


def update_admin_account(
    db: Session, principal: PrincipalContext, admin_id: str, payload: UpdateAccountRequest
) -> User:
    admin_user = db.get(User, admin_id)
    if not admin_user or admin_user.role != UserRole.ADMIN.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin account not found.")

    if payload.email is not None:
        _ensure_unique_username_email(db, None, payload.email, exclude_user_id=admin_user.id)
        admin_user.email = payload.email
    if payload.full_name is not None:
        admin_user.full_name = payload.full_name.strip()
    if payload.contact_info is not None:
        admin_user.contact_info = payload.contact_info
    if payload.unit_designation is not None:
        admin_user.unit_designation = payload.unit_designation
    if payload.is_active is not None:
        admin_user.is_active = payload.is_active
        if not payload.is_active:
            _revoke_all_user_sessions(db, admin_user.id)

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=admin_user.id,
        action="ADMIN_UPDATED",
        entity_type="User",
        entity_id=admin_user.id,
        metadata_json={"is_active": admin_user.is_active},
    )
    db.commit()
    db.refresh(admin_user)
    return admin_user


def reset_admin_password(db: Session, principal: PrincipalContext, admin_id: str, new_password: str) -> None:
    admin_user = db.get(User, admin_id)
    if not admin_user or admin_user.role != UserRole.ADMIN.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Admin account not found.")

    validate_password_complexity(new_password)
    admin_user.password_history_json = push_password_history(admin_user.password_history_json, admin_user.password_hash)
    admin_user.password_hash = hash_password(new_password)
    admin_user.password_changed_at = datetime.now(timezone.utc)
    admin_user.must_change_password = True
    admin_user.failed_login_attempts = 0
    admin_user.locked_until = None
    _revoke_all_user_sessions(db, admin_user.id)
    _mark_user_pending_resets_resolved(db, admin_user.id, principal.user_id, "Password reset directly by Super Admin.")

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=admin_user.id,
        action="ADMIN_CREDENTIALS_RESET",
        entity_type="User",
        entity_id=admin_user.id,
    )
    db.commit()


# =========================================================
# ADMIN (AND SUPER ADMIN VIEW) -> USER MANAGEMENT
# =========================================================

def _get_scoped_user_or_404(db: Session, principal: PrincipalContext, target_user_id: str) -> User:
    target = db.get(User, target_user_id)
    if not target or target.role != UserRole.USER.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User account not found.")
    if principal.is_admin and target.created_by_admin_id != principal.user_id:
        # Strict Admin Data Isolation: never leak existence of another Admin's user
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User account not found.")
    if principal.is_user and target.parent_user_id != principal.user_id:
        # Parent User can only view Sub-Users directly reporting to them
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User account not found.")
    return target


def list_users_with_stats(
    db: Session,
    principal: PrincipalContext,
    *,
    admin_filter_id: Optional[str] = None,
    search: Optional[str] = None,
    include_self: bool = False,
) -> list[dict[str, Any]]:
    stmt = select(User).where(User.role == UserRole.USER.value).order_by(User.created_at.desc())

    if principal.is_admin:
        stmt = stmt.where((User.created_by_admin_id == principal.user_id) | (User.created_by_admin_id.is_(None)))
    elif principal.is_super_admin and admin_filter_id:
        stmt = stmt.where(User.created_by_admin_id == admin_filter_id)

    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where((User.full_name.ilike(term)) | (User.username.ilike(term)) | (User.unit_designation.ilike(term)))

    users = list(db.scalars(stmt).all())
    if include_self and principal.is_admin:
        self_admin = db.get(User, principal.user_id)
        if self_admin and self_admin.is_active:
            users.insert(0, self_admin)
    admin_names: dict[str, str] = {}

    results = []
    for u in users:
        if u.created_by_admin_id and u.created_by_admin_id not in admin_names:
            adm = db.get(User, u.created_by_admin_id)
            admin_names[u.created_by_admin_id] = adm.full_name if adm else "Unknown Admin"

        assigned_count = (
            db.scalar(select(func.count(FeedbackForm.id)).where(FeedbackForm.assigned_user_id == u.id)) or 0
        )
        submitted_count = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.assigned_user_id == u.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        pending_count = max(0, assigned_count - submitted_count)
        completion_pct = round((submitted_count / assigned_count) * 100, 1) if assigned_count > 0 else 0.0

        results.append(
            {
                "id": u.id,
                "username": u.username,
                "full_name": u.full_name,
                "email": u.email,
                "contact_info": u.contact_info,
                "unit_designation": u.unit_designation,
                "is_active": u.is_active,
                "is_self": u.id == principal.user_id and u.role == UserRole.ADMIN.value,
                "role": u.role,
                "created_by_admin_id": u.created_by_admin_id,
                "parent_user_id": u.parent_user_id,
                "parent_user_name": (db.get(User, u.parent_user_id).full_name if u.parent_user_id and db.get(User, u.parent_user_id) else None),
                "owning_admin_name": (
                    admin_names.get(u.created_by_admin_id or "", "")
                    if u.created_by_admin_id
                    else ("Shared Formation (All Admins)" if u.role == UserRole.USER.value else "")
                ),
                "created_at": u.created_at,
                "updated_at": u.updated_at,
                "stats": {
                    "assigned_forms": assigned_count,
                    "submitted_forms": submitted_count,
                    "pending_forms": pending_count,
                    "completion_percentage": completion_pct,
                },
            }
        )
    return results


def create_user_account(db: Session, principal: PrincipalContext, payload: CreateAccountRequest) -> User:
    owner_admin_id = principal.user_id
    parent_user_id = None
    if principal.is_super_admin:
        owner_admin_id = payload.admin_id or ""
        owner_admin = db.get(User, owner_admin_id) if owner_admin_id else None
        if not owner_admin or owner_admin.role != UserRole.ADMIN.value:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select a valid Admin for this user.")
        if payload.parent_user_id:
            parent = db.get(User, payload.parent_user_id)
            if (
                not parent
                or parent.role != UserRole.USER.value
                or parent.created_by_admin_id != owner_admin_id
                or parent.parent_user_id is not None
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Sub-User parent must be a top-level User under the selected Admin.",
                )
            parent_user_id = parent.id
    elif not principal.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admin or Super Admin can create operational Users.")
    _ensure_unique_username_email(db, payload.username, payload.email)
    validate_password_complexity(payload.password)
    new_user = User(
        username=payload.username.strip(),
        full_name=payload.full_name.strip(),
        email=payload.email,
        contact_info=payload.contact_info,
        unit_designation=payload.unit_designation,
        password_hash=hash_password(payload.password),
        password_changed_at=datetime.now(timezone.utc),
        password_history_json=[],
        role=UserRole.USER.value,
        created_by_admin_id=owner_admin_id,
        parent_user_id=parent_user_id,
        is_active=payload.is_active,
    )
    db.add(new_user)
    db.flush()

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=owner_admin_id,
        action="USER_CREATED",
        entity_type="User",
        entity_id=new_user.id,
        metadata_json={"username": new_user.username, "full_name": new_user.full_name},
    )
    db.commit()
    db.refresh(new_user)
    return new_user


def update_user_account(
    db: Session, principal: PrincipalContext, user_id: str, payload: UpdateAccountRequest
) -> User:
    target = _get_scoped_user_or_404(db, principal, user_id)
    if payload.email is not None:
        _ensure_unique_username_email(db, None, payload.email, exclude_user_id=target.id)
        target.email = payload.email
    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()
    if payload.contact_info is not None:
        target.contact_info = payload.contact_info
    if payload.unit_designation is not None:
        target.unit_designation = payload.unit_designation
    if payload.is_active is not None:
        target.is_active = payload.is_active
        if not payload.is_active:
            _revoke_all_user_sessions(db, target.id)

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=target.created_by_admin_id,
        action="USER_UPDATED",
        entity_type="User",
        entity_id=target.id,
        metadata_json={"is_active": target.is_active},
    )
    db.commit()
    db.refresh(target)
    return target


def reset_user_password(db: Session, principal: PrincipalContext, user_id: str, new_password: str) -> None:
    target = _get_scoped_user_or_404(db, principal, user_id)
    validate_password_complexity(new_password)
    target.password_history_json = push_password_history(target.password_history_json, target.password_hash)
    target.password_hash = hash_password(new_password)
    target.password_changed_at = datetime.now(timezone.utc)
    target.must_change_password = True
    target.failed_login_attempts = 0
    target.locked_until = None
    _revoke_all_user_sessions(db, target.id)
    _mark_user_pending_resets_resolved(db, target.id, principal.user_id, "Password reset directly by Administrator.")

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=target.created_by_admin_id,
        action="USER_CREDENTIALS_RESET",
        entity_type="User",
        entity_id=target.id,
    )
    db.commit()


def get_user_detail_with_assignments(db: Session, principal: PrincipalContext, user_id: str) -> dict[str, Any]:
    target = _get_scoped_user_or_404(db, principal, user_id)
    forms_rows = db.execute(
        select(FeedbackForm, EquipmentItem, Distribution)
        .join(EquipmentItem, FeedbackForm.equipment_item_id == EquipmentItem.id)
        .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
        .where(FeedbackForm.assigned_user_id == target.id)
        .order_by(FeedbackForm.created_at.desc())
    ).all()

    assignments = []
    for form, item, dist in forms_rows:
        sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == form.id))
        assignments.append(
            {
                "feedback_form_id": form.id,
                "form_reference": form.form_reference,
                "equipment_item_id": item.id,
                "equipment_identifier": item.equipment_identifier,
                "serial_number": item.serial_number,
                "equipment_name": dist.equipment_name,
                "distribution_id": dist.id,
                "distribution_reference": dist.reference_code,
                "status": form.status,
                "submitted_at": sub.submitted_at if sub else None,
            }
        )

    return {
        "user": {
            "id": target.id,
            "username": target.username,
            "full_name": target.full_name,
            "email": target.email,
            "contact_info": target.contact_info,
            "unit_designation": target.unit_designation,
            "is_active": target.is_active,
            "created_at": target.created_at,
        },
        "assignments": assignments,
    }


def _revoke_all_user_sessions(db: Session, user_id: str) -> None:
    now = datetime.now(timezone.utc)
    sessions = db.scalars(
        select(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
    ).all()
    for s in sessions:
        s.revoked_at = now


def _mark_user_pending_resets_resolved(db: Session, user_id: str, resolver_id: str, notes: str) -> None:
    now = datetime.now(timezone.utc)
    pending = db.scalars(
        select(PasswordResetRequest).where(
            PasswordResetRequest.user_id == user_id,
            PasswordResetRequest.status == PasswordResetStatus.PENDING.value,
        )
    ).all()
    for req in pending:
        req.status = PasswordResetStatus.APPROVED.value
        req.resolved_by = resolver_id
        req.resolution_notes = notes
        req.resolved_at = now


def _generate_temp_password() -> str:
    alphabet = string.ascii_uppercase + string.digits
    p1 = "".join(secrets.choice(alphabet) for _ in range(4))
    p2 = "".join(secrets.choice(alphabet) for _ in range(4))
    return f"Tmp#{p1}-{p2}"


# =========================================================
# CHAIN-OF-COMMAND OFFLINE PASSWORD RESET REQUESTS
# =========================================================

def submit_password_reset_request(
    db: Session,
    *,
    username: str,
    reason: Optional[str] = "",
    ip_address: Optional[str] = None,
) -> dict[str, Any]:
    """
    Air-gapped forgot-password request.
    Never discloses whether a username exists or its role.
    Routes USER -> owning Formation Admin; ADMIN -> Super Admin.
    SUPER_ADMIN cannot be reset via web UI (CLI recovery only).
    """
    generic_msg = (
        "If the account exists and is eligible, your password reset request has been forwarded "
        "to your supervising administrator."
    )
    normalized = username.strip()
    user = db.scalar(select(User).where(func.lower(User.username) == normalized.lower()))
    if not user or not user.is_active or user.role == UserRole.SUPER_ADMIN.value:
        return {"detail": generic_msg}

    approver_admin_id = None
    existing = db.scalar(
        select(PasswordResetRequest).where(
            PasswordResetRequest.user_id == user.id,
            PasswordResetRequest.status == PasswordResetStatus.PENDING.value,
        )
    )
    clean_reason = (reason or "").strip()[:400] or None
    if existing:
        existing.reason = clean_reason or existing.reason
        existing.requested_ip = ip_address
        existing.created_at = datetime.now(timezone.utc)
        req_id = existing.id
    else:
        req = PasswordResetRequest(
            user_id=user.id,
            requester_role=user.role,
            approver_admin_id=approver_admin_id,
            reason=clean_reason,
            status=PasswordResetStatus.PENDING.value,
            requested_ip=ip_address,
        )
        db.add(req)
        db.flush()
        req_id = req.id

    # Auto-notify Super Admin(s) of incoming offline password reset request
    from app.services.notification_service import notify_users

    super_admin_ids = list(
        db.scalars(
            select(User.id).where(User.role == UserRole.SUPER_ADMIN.value, User.is_active.is_(True))
        ).all()
    )
    notify_users(
        db,
        super_admin_ids,
        title="Password Reset Requested",
        message=f"{user.full_name} (@{user.username}) requested an offline password reset.",
        category="PASSWORD_RESET",
        sender_user_id=user.id,
        link_path="/super-admin/admins",
        commit=False,
    )

    log_activity(
        db,
        actor_id=user.id,
        actor_role=user.role,
        admin_scope_id=user.created_by_admin_id if user.role == UserRole.USER.value else user.id,
        action="PASSWORD_RESET_REQUESTED",
        entity_type="PasswordResetRequest",
        entity_id=req_id,
        ip_address=ip_address,
        metadata_json={"username": user.username},
    )
    db.commit()
    return {"detail": generic_msg}


def list_password_reset_requests(
    db: Session,
    principal: PrincipalContext,
    *,
    status_filter: Optional[str] = "PENDING",
    target_role: Optional[str] = None,
) -> list[dict[str, Any]]:
    if not principal.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can view password reset requests.",
        )
    stmt = (
        select(PasswordResetRequest, User)
        .join(User, PasswordResetRequest.user_id == User.id)
        .order_by(PasswordResetRequest.created_at.desc())
    )
    if target_role in (UserRole.ADMIN.value, UserRole.USER.value):
        stmt = stmt.where(PasswordResetRequest.requester_role == target_role)

    if status_filter and status_filter != "ALL":
        stmt = stmt.where(PasswordResetRequest.status == status_filter)

    rows = db.execute(stmt.limit(100)).all()
    out = []
    for req, usr in rows:
        approver_name = None
        if req.approver_admin_id:
            adm = db.get(User, req.approver_admin_id)
            approver_name = adm.full_name if adm else None
        out.append(
            {
                "id": req.id,
                "user_id": usr.id,
                "username": usr.username,
                "full_name": usr.full_name,
                "unit_designation": usr.unit_designation,
                "contact_info": usr.contact_info,
                "requester_role": req.requester_role,
                "approver_admin_id": req.approver_admin_id,
                "approver_admin_name": approver_name,
                "reason": req.reason,
                "status": req.status,
                "resolution_notes": req.resolution_notes,
                "created_at": req.created_at,
                "resolved_at": req.resolved_at,
            }
        )
    return out


def resolve_password_reset_request(
    db: Session,
    principal: PrincipalContext,
    *,
    request_id: str,
    action: str,
    temporary_password: Optional[str] = None,
    resolution_notes: Optional[str] = "",
) -> dict[str, Any]:
    req = db.get(PasswordResetRequest, request_id)
    if not req:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Password reset request not found.")
    if req.status != PasswordResetStatus.PENDING.value:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This request has already been resolved.")

    target = db.get(User, req.user_id)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target account not found.")

    # Only Super Admin can approve or reject password reset requests
    if not principal.is_super_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can resolve password reset requests.",
        )

    now = datetime.now(timezone.utc)
    notes = (resolution_notes or "").strip()[:300] or None
    issued_temp_pwd: Optional[str] = None

    if action == "APPROVE":
        issued_temp_pwd = (temporary_password or "").strip() or _generate_temp_password()
        target.password_hash = hash_password(issued_temp_pwd)
        target.must_change_password = True
        _revoke_all_user_sessions(db, target.id)
        req.status = PasswordResetStatus.APPROVED.value
        req.resolved_by = principal.user_id
        req.resolution_notes = notes or "Approved and temporary password issued."
        req.resolved_at = now
        audit_action = "PASSWORD_RESET_APPROVED"
    else:
        req.status = PasswordResetStatus.REJECTED.value
        req.resolved_by = principal.user_id
        req.resolution_notes = notes or "Rejected by administrator."
        req.resolved_at = now
        audit_action = "PASSWORD_RESET_REJECTED"

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=target.created_by_admin_id if target.role == UserRole.USER.value else target.id,
        action=audit_action,
        entity_type="PasswordResetRequest",
        entity_id=req.id,
        metadata_json={"target_username": target.username, "action": action},
    )
    db.commit()

    return {
        "id": req.id,
        "status": req.status,
        "target_username": target.username,
        "target_full_name": target.full_name,
        "temporary_password": issued_temp_pwd,
        "must_change_password": target.must_change_password,
    }
