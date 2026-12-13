from typing import Any, Dict, Optional
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import ActivityLog, User


def log_activity(
    db: Session,
    *,
    actor_id: Optional[str],
    actor_role: Optional[str],
    admin_scope_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    ip_address: Optional[str] = None,
    metadata_json: Optional[Dict[str, Any]] = None,
) -> ActivityLog:
    entry = ActivityLog(
        actor_id=actor_id,
        actor_role=actor_role,
        admin_scope_id=admin_scope_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        ip_address=ip_address,
        metadata_json=metadata_json or {},
    )
    db.add(entry)
    return entry


def list_activity_logs(
    db: Session,
    principal: PrincipalContext,
    *,
    action: Optional[str] = None,
    entity_type: Optional[str] = None,
    actor_id: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = (
        select(ActivityLog, User.username, User.full_name)
        .outerjoin(User, ActivityLog.actor_id == User.id)
        .order_by(desc(ActivityLog.created_at))
    )

    if principal.is_admin:
        stmt = stmt.where(ActivityLog.admin_scope_id == principal.user_id)
    elif principal.is_user:
        stmt = stmt.where(ActivityLog.actor_id == principal.user_id)

    if action:
        stmt = stmt.where(ActivityLog.action == action)
    if entity_type:
        stmt = stmt.where(ActivityLog.entity_type == entity_type)
    if actor_id and principal.is_super_admin:
        stmt = stmt.where(ActivityLog.actor_id == actor_id)

    rows = db.execute(stmt.offset(offset).limit(min(limit, 500))).all()
    items = []
    for log_row, username, full_name in rows:
        items.append(
            {
                "id": log_row.id,
                "actor_id": log_row.actor_id,
                "actor_username": username or "system",
                "actor_name": full_name or "System / Unauthenticated",
                "actor_role": log_row.actor_role,
                "admin_scope_id": log_row.admin_scope_id,
                "action": log_row.action,
                "entity_type": log_row.entity_type,
                "entity_id": log_row.entity_id,
                "ip_address": log_row.ip_address,
                "metadata_json": log_row.metadata_json or {},
                "created_at": log_row.created_at,
            }
        )
    return {"items": items, "limit": limit, "offset": offset}
