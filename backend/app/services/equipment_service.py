from typing import Any, Optional
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import (
    Distribution,
    EquipmentCategory,
    FeedbackForm,
    FeedbackFormStatus,
    User,
)
from app.schemas.api_schemas import CreateCategoryRequest, UpdateCategoryRequest
from app.services.activity_service import log_activity


def list_categories(
    db: Session,
    principal: PrincipalContext,
    *,
    admin_filter_id: Optional[str] = None,
    active_only: bool = False,
) -> list[dict[str, Any]]:
    stmt = select(EquipmentCategory).order_by(EquipmentCategory.name.asc())

    if principal.is_admin:
        stmt = stmt.where(EquipmentCategory.admin_id == principal.user_id)
    elif principal.is_super_admin and admin_filter_id:
        stmt = stmt.where(EquipmentCategory.admin_id == admin_filter_id)
    elif principal.is_user:
        stmt = stmt.where(EquipmentCategory.admin_id == principal.admin_scope_id)

    if active_only:
        stmt = stmt.where(EquipmentCategory.is_active.is_(True))

    categories = db.scalars(stmt).all()
    admin_cache: dict[str, str] = {}
    results = []

    for cat in categories:
        if cat.admin_id not in admin_cache:
            adm = db.get(User, cat.admin_id)
            admin_cache[cat.admin_id] = adm.full_name if adm else "Admin"

        dist_count = (
            db.scalar(select(func.count(Distribution.id)).where(Distribution.equipment_category_id == cat.id)) or 0
        )
        total_eqpt = (
            db.scalar(
                select(func.coalesce(func.sum(Distribution.total_quantity), 0)).where(
                    Distribution.equipment_category_id == cat.id
                )
            )
            or 0
        )
        submitted_count = (
            db.scalar(
                select(func.count(FeedbackForm.id))
                .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
                .where(
                    Distribution.equipment_category_id == cat.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )

        results.append(
            {
                "id": cat.id,
                "name": cat.name,
                "description": cat.description,
                "admin_id": cat.admin_id,
                "admin_name": admin_cache[cat.admin_id],
                "is_active": cat.is_active,
                "distributions_count": dist_count,
                "total_equipment_quantity": int(total_eqpt),
                "submitted_forms": submitted_count,
                "pending_forms": max(0, int(total_eqpt) - submitted_count),
                "created_at": cat.created_at,
                "updated_at": cat.updated_at,
            }
        )
    return results


def create_category(db: Session, principal: PrincipalContext, payload: CreateCategoryRequest) -> EquipmentCategory:
    if not principal.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Admin accounts create equipment classifications for their formation.",
        )

    existing = db.scalar(
        select(EquipmentCategory).where(
            EquipmentCategory.admin_id == principal.user_id,
            func.lower(EquipmentCategory.name) == payload.name.strip().lower(),
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Classification '{payload.name}' already exists in your account.",
        )

    cat = EquipmentCategory(
        admin_id=principal.user_id,
        name=payload.name.strip(),
        description=(payload.description or "").strip(),
        is_active=payload.is_active,
    )
    db.add(cat)
    db.flush()

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.user_id,
        action="CATEGORY_CREATED",
        entity_type="EquipmentCategory",
        entity_id=cat.id,
        metadata_json={"name": cat.name},
    )
    db.commit()
    db.refresh(cat)
    return cat


def update_category(
    db: Session, principal: PrincipalContext, category_id: str, payload: UpdateCategoryRequest
) -> EquipmentCategory:
    cat = db.get(EquipmentCategory, category_id)
    if not cat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Equipment classification not found.")
    if not principal.is_admin or cat.admin_id != principal.user_id:
        # Admins cannot modify another Admin's categories (PRD §6)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Equipment classification not found.")

    if payload.name is not None:
        dup = db.scalar(
            select(EquipmentCategory).where(
                EquipmentCategory.admin_id == principal.user_id,
                func.lower(EquipmentCategory.name) == payload.name.strip().lower(),
                EquipmentCategory.id != cat.id,
            )
        )
        if dup:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Classification '{payload.name}' already exists.",
            )
        cat.name = payload.name.strip()

    if payload.description is not None:
        cat.description = payload.description.strip()
    if payload.is_active is not None:
        cat.is_active = payload.is_active

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.user_id,
        action="CATEGORY_UPDATED",
        entity_type="EquipmentCategory",
        entity_id=cat.id,
        metadata_json={"name": cat.name, "is_active": cat.is_active},
    )
    db.commit()
    db.refresh(cat)
    return cat
