from typing import Any, Iterable, Optional

from fastapi import HTTPException, status
from sqlalchemy import desc, func, select, update
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import (
    Distribution,
    FeedbackForm,
    FeedbackFormStatus,
    Notification,
    User,
    UserRole,
)
from app.schemas.api_schemas import SendNotificationRequest
from app.services.activity_service import log_activity


def notify_users(
    db: Session,
    recipient_ids: Iterable[str],
    *,
    title: str,
    message: str,
    category: str = "INFO",
    sender_user_id: Optional[str] = None,
    link_path: Optional[str] = None,
    commit: bool = False,
    log_audit: bool = True,
) -> int:
    """Creates in-app notification rows for each unique recipient_id and logs system notification audit trail."""
    unique_ids = list(dict.fromkeys(rid for rid in recipient_ids if rid))
    if not unique_ids:
        return 0
    clean_title = title.strip()[:180]
    clean_msg = message.strip()[:2000]
    for rid in unique_ids:
        db.add(
            Notification(
                recipient_user_id=rid,
                sender_user_id=sender_user_id,
                title=clean_title,
                message=clean_msg,
                category=category,
                link_path=link_path,
                is_read=False,
            )
        )
    if log_audit:
        sender = db.get(User, sender_user_id) if sender_user_id else None
        log_activity(
            db,
            actor_id=sender.id if sender else None,
            actor_role=sender.role if sender else "SYSTEM",
            action="SYSTEM_NOTIFICATION_SENT",
            entity_type="Notification",
            entity_id=None,
            metadata_json={
                "title": clean_title,
                "category": category,
                "recipient_count": len(unique_ids),
            },
        )
    if commit:
        db.commit()
    return len(unique_ids)


def list_notifications(
    db: Session,
    principal: PrincipalContext,
    *,
    limit: int = 40,
) -> dict[str, Any]:
    safe_limit = max(1, min(limit, 100))
    rows = db.scalars(
        select(Notification)
        .where(Notification.recipient_user_id == principal.user_id)
        .order_by(desc(Notification.created_at))
        .limit(safe_limit)
    ).all()

    unread_count = (
        db.scalar(
            select(func.count(Notification.id)).where(
                Notification.recipient_user_id == principal.user_id,
                Notification.is_read.is_(False),
            )
        )
        or 0
    )

    sender_ids = {r.sender_user_id for r in rows if r.sender_user_id}
    sender_names: dict[str, str] = {}
    if sender_ids:
        for u in db.scalars(select(User).where(User.id.in_(sender_ids))).all():
            sender_names[u.id] = u.full_name

    return {
        "unread_count": int(unread_count),
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "category": n.category,
                "link_path": n.link_path,
                "is_read": n.is_read,
                "sender_name": sender_names.get(n.sender_user_id, "PARAKH System")
                if n.sender_user_id
                else "PARAKH System",
                "created_at": n.created_at,
            }
            for n in rows
        ],
    }


def mark_notification_read(db: Session, principal: PrincipalContext, notif_id: str) -> dict[str, Any]:
    notif = db.get(Notification, notif_id)
    if not notif or notif.recipient_user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.is_read = True
    db.commit()
    return {"id": notif.id, "is_read": True}


def mark_all_notifications_read(db: Session, principal: PrincipalContext) -> dict[str, Any]:
    db.execute(
        update(Notification)
        .where(
            Notification.recipient_user_id == principal.user_id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    db.commit()
    return {"marked_all_read": True}


def _resolve_allowed_recipient_pool(db: Session, principal: PrincipalContext) -> list[User]:
    """Returns active users that the current principal is permitted to notify."""
    if principal.is_super_admin:
        return list(
            db.scalars(
                select(User)
                .where(User.is_active.is_(True), User.id != principal.user_id)
                .order_by(User.full_name.asc())
            ).all()
        )
    if principal.is_admin:
        # Admin can notify their own users + shared formation users + fellow admins (if needed for SYSTEM)
        return list(
            db.scalars(
                select(User)
                .where(
                    User.is_active.is_(True),
                    User.id != principal.user_id,
                    (
                        (User.role == UserRole.USER.value)
                        & ((User.created_by_admin_id == principal.user_id) | (User.created_by_admin_id.is_(None)))
                    ),
                )
                .order_by(User.full_name.asc())
            ).all()
        )
    # Parent User can notify their direct Sub-Users
    return list(
        db.scalars(
            select(User)
            .where(
                User.is_active.is_(True),
                User.parent_user_id == principal.user_id,
            )
            .order_by(User.full_name.asc())
        ).all()
    )


def list_notifiable_targets(db: Session, principal: PrincipalContext) -> dict[str, Any]:
    """Returns users and distributions the principal can target when sending a reminder/notification."""
    pool = _resolve_allowed_recipient_pool(db, principal)
    users_out = [
        {
            "id": u.id,
            "username": u.username,
            "full_name": u.full_name,
            "role": "SUB_USER" if (u.role == UserRole.USER.value and u.parent_user_id) else u.role,
            "unit_designation": u.unit_designation or "",
        }
        for u in pool
    ]

    dists_out = []
    if principal.is_super_admin or principal.is_admin:
        d_stmt = select(Distribution).order_by(desc(Distribution.created_at)).limit(50)
        if principal.is_admin:
            d_stmt = d_stmt.where(Distribution.admin_id == principal.user_id)
        for d in db.scalars(d_stmt).all():
            pending_cnt = (
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == d.id,
                        FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value,
                    )
                )
                or 0
            )
            dists_out.append(
                {
                    "id": d.id,
                    "reference_code": d.reference_code,
                    "equipment_name": d.equipment_name,
                    "pending_count": int(pending_cnt),
                }
            )

    branches_out = []
    if principal.is_super_admin:
        admins = db.scalars(
            select(User)
            .where(User.role == UserRole.ADMIN.value, User.is_active.is_(True))
            .order_by(User.full_name.asc())
        ).all()
        for adm in admins:
            direct_ids = set(
                db.scalars(
                    select(User.id).where(
                        User.is_active.is_(True),
                        User.created_by_admin_id == adm.id,
                    )
                ).all()
            )
            dist_user_ids = set(
                db.scalars(
                    select(FeedbackForm.assigned_user_id)
                    .where(
                        FeedbackForm.admin_id == adm.id,
                        FeedbackForm.assigned_user_id.is_not(None),
                    )
                    .distinct()
                ).all()
            )
            member_ids = {adm.id} | direct_ids | {uid for uid in dist_user_ids if uid}
            if member_ids:
                sub_ids = set(
                    db.scalars(
                        select(User.id).where(
                            User.is_active.is_(True),
                            User.parent_user_id.in_(member_ids),
                        )
                    ).all()
                )
                member_ids |= sub_ids
            branches_out.append(
                {
                    "id": adm.id,
                    "full_name": adm.full_name,
                    "username": adm.username,
                    "unit_designation": adm.unit_designation or "",
                    "member_count": len(member_ids),
                }
            )

    return {
        "can_send": principal.is_super_admin or principal.is_admin or len(users_out) > 0,
        "can_broadcast_system": principal.is_super_admin or principal.is_admin,
        "users": users_out,
        "distributions": dists_out,
        "branches": branches_out,
    }


def send_manual_notification(
    db: Session,
    principal: PrincipalContext,
    payload: SendNotificationRequest,
) -> dict[str, Any]:
    """
    Sends a manual notification or reminder to:
      - USERS: specific selected user_ids (1 or many)
      - DISTRIBUTION_PENDING: every user/sub-user with pending forms in a distribution
      - UNIT: all active users in the Admin's unit/formations (or Parent User's Sub-Users)
      - SYSTEM: whole system (all active users/admins for Super Admin; all accessible users & admins for Admin)
    """
    allowed_pool = _resolve_allowed_recipient_pool(db, principal)
    allowed_ids = {u.id for u in allowed_pool}

    recipient_ids: list[str] = []
    default_link = payload.link_path

    if payload.scope == "USERS":
        if not payload.user_ids:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select at least one recipient.")
        recipient_ids = [uid for uid in payload.user_ids if uid in allowed_ids]
        if not recipient_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Selected recipients are not within your permitted scope.",
            )
        if not default_link:
            default_link = "/user/forms"

    elif payload.scope == "DISTRIBUTION_PENDING":
        if not (principal.is_super_admin or principal.is_admin):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not permitted for distribution reminders.")
        if not payload.distribution_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Select a distribution.")
        dist = db.get(Distribution, payload.distribution_id)
        if not dist or (principal.is_admin and dist.admin_id != principal.user_id):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribution not found.")
        pending_user_ids = db.scalars(
            select(FeedbackForm.assigned_user_id)
            .where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value,
                FeedbackForm.assigned_user_id.is_not(None),
            )
            .distinct()
        ).all()
        recipient_ids = [uid for uid in pending_user_ids if uid and uid != principal.user_id]
        if not recipient_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No pending assigned users found in this distribution.",
            )
        if not default_link:
            default_link = "/user/forms"

    elif payload.scope == "UNIT":
        if principal.is_super_admin:
            if not payload.branch_admin_id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Select a branch to notify.",
                )
            branch_admin = db.get(User, payload.branch_admin_id)
            if not branch_admin or branch_admin.role != UserRole.ADMIN.value or not branch_admin.is_active:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected branch not found.")
            direct_ids = set(
                db.scalars(
                    select(User.id).where(
                        User.is_active.is_(True),
                        User.created_by_admin_id == branch_admin.id,
                    )
                ).all()
            )
            dist_user_ids = set(
                db.scalars(
                    select(FeedbackForm.assigned_user_id)
                    .where(
                        FeedbackForm.admin_id == branch_admin.id,
                        FeedbackForm.assigned_user_id.is_not(None),
                    )
                    .distinct()
                ).all()
            )
            branch_member_ids = {branch_admin.id} | direct_ids | {uid for uid in dist_user_ids if uid}
            sub_ids = set(
                db.scalars(
                    select(User.id).where(
                        User.is_active.is_(True),
                        User.parent_user_id.in_(branch_member_ids),
                    )
                ).all()
            )
            branch_member_ids |= sub_ids
            branch_member_ids.discard(principal.user_id)
            recipient_ids = list(branch_member_ids)
        else:
            recipient_ids = [u.id for u in allowed_pool]
        if not recipient_ids:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active recipients found in this branch.")
        if not default_link:
            default_link = "/user/forms"

    elif payload.scope == "SYSTEM":
        if not (principal.is_super_admin or principal.is_admin):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins or Super Admin can broadcast.")
        all_active = db.scalars(
            select(User.id).where(User.is_active.is_(True), User.id != principal.user_id)
        ).all()
        recipient_ids = list(all_active)
        if not recipient_ids:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active recipients in the system.")

    count = notify_users(
        db,
        recipient_ids,
        title=payload.title,
        message=payload.message,
        category="REMINDER",
        sender_user_id=principal.user_id,
        link_path=default_link,
        commit=False,
        log_audit=False,
    )

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.admin_scope_id,
        action="NOTIFICATION_SENT",
        entity_type="Notification",
        entity_id=payload.distribution_id or payload.scope,
        metadata_json={
            "scope": payload.scope,
            "recipients_count": count,
            "title": payload.title[:80],
        },
    )
    db.commit()
    return {"sent_count": count, "scope": payload.scope}
