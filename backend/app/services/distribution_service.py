import re
import uuid
from datetime import datetime, timezone
from typing import Any, Optional
from fastapi import HTTPException, status
from sqlalchemy import func, insert, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import (
    Distribution,
    DistributionStatus,
    EquipmentCategory,
    EquipmentItem,
    EquipmentItemStatus,
    FeedbackForm,
    FeedbackFormStatus,
    FeedbackSubmission,
    FormTemplate,
    FormTemplateVersion,
    TemplateStatus,
    User,
    UserRole,
)
from app.schemas.api_schemas import (
    BulkAssignEquipmentRequest,
    CreateDistributionRequest,
    UpdateEquipmentItemMetaRequest,
)
from app.services.activity_service import log_activity


def _generate_distribution_ref(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    total = (db.scalar(select(func.count(Distribution.id))) or 0) + 1
    candidate = f"DIST-{year}-{total:04d}"
    while db.scalar(select(Distribution).where(Distribution.reference_code == candidate)):
        total += 1
        candidate = f"DIST-{year}-{total:04d}"
    return candidate


def _sanitize_prefix(prefix: Optional[str], equipment_name: str) -> str:
    if prefix and prefix.strip():
        clean = re.sub(r"[^A-Z0-9\-]", "", prefix.strip().upper())[:20]
        if clean:
            return clean
    words = re.findall(r"[A-Za-z0-9]+", equipment_name.upper())
    acronym = "".join(w[:3] for w in words[:3])[:10] or "EQPT"
    return acronym


def _validate_admin_owns_user(db: Session, admin_id: str, user_id: str) -> User:
    u = db.get(User, user_id)
    is_self_admin = bool(u and u.id == admin_id and u.role == UserRole.ADMIN.value)
    is_owned_user = bool(u and u.role == UserRole.USER.value and u.created_by_admin_id == admin_id)
    is_shared_user = bool(u and u.role == UserRole.USER.value and u.created_by_admin_id is None)
    if not u or not (is_self_admin or is_owned_user or is_shared_user):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Assigned user '{user_id}' does not belong to your Admin account.",
        )
    if not u.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"User '{u.full_name}' is inactive and cannot be assigned equipment.",
        )
    return u


def sync_distribution_derived_status(db: Session, dist: Distribution) -> str:
    """Derives distribution workflow status from underlying feedback form states (PRD §8.5)."""
    if dist.status in (DistributionStatus.CANCELLED.value, DistributionStatus.DRAFT.value):
        return dist.status

    total_forms = db.scalar(select(func.count(FeedbackForm.id)).where(FeedbackForm.distribution_id == dist.id)) or 0
    if total_forms == 0:
        return dist.status

    submitted = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
            )
        )
        or 0
    )
    in_prog = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status == FeedbackFormStatus.IN_PROGRESS.value,
            )
        )
        or 0
    )

    if submitted >= total_forms:
        dist.status = DistributionStatus.COMPLETED.value
    elif submitted > 0 or in_prog > 0:
        dist.status = DistributionStatus.IN_PROGRESS.value
    else:
        dist.status = DistributionStatus.ACTIVE.value

    return dist.status


def create_distribution(
    db: Session, principal: PrincipalContext, payload: CreateDistributionRequest
) -> dict[str, Any]:
    """
    Critical Business Requirement (PRD §8.2):
    Generates N individual EquipmentItems AND N individual FeedbackForms atomically
    inside a single database transaction.
    """
    if not principal.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Admin accounts create equipment distributions.",
        )

    # 1. Verify Admin owns the EquipmentCategory
    category = db.get(EquipmentCategory, payload.equipment_category_id)
    if not category or category.admin_id != principal.user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected equipment classification was not found in your account.",
        )
    if not category.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected equipment classification is inactive.",
        )

    # 2. Resolve latest published FormTemplateVersion
    tmpl = db.get(FormTemplate, payload.template_id)
    if not tmpl or tmpl.status != TemplateStatus.ACTIVE.value or not tmpl.current_published_version_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected form template is not active or has no published version.",
        )
    template_version_id = tmpl.current_published_version_id

    # 3. Validate all user assignments belong to this Admin
    validated_users: set[str] = set()
    if payload.default_user_id:
        _validate_admin_owns_user(db, principal.user_id, payload.default_user_id)
        validated_users.add(payload.default_user_id)

    seq_to_user: dict[int, Optional[str]] = {
        seq: payload.default_user_id for seq in range(1, payload.total_quantity + 1)
    }

    for rule in payload.allocations:
        if rule.start_sequence > rule.end_sequence or rule.end_sequence > payload.total_quantity:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid allocation range {rule.start_sequence}-{rule.end_sequence} for quantity {payload.total_quantity}.",
            )
        if rule.user_id not in validated_users:
            _validate_admin_owns_user(db, principal.user_id, rule.user_id)
            validated_users.add(rule.user_id)
        for seq in range(rule.start_sequence, rule.end_sequence + 1):
            seq_to_user[seq] = rule.user_id

    custom_by_seq: dict[int, Any] = {}
    for c in payload.custom_items:
        if c.sequence < 1 or c.sequence > payload.total_quantity:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid item sequence {c.sequence}.")
        if c.assigned_user_id and c.assigned_user_id not in validated_users:
            _validate_admin_owns_user(db, principal.user_id, c.assigned_user_id)
            validated_users.add(c.assigned_user_id)
        if c.assigned_user_id is not None:
            seq_to_user[c.sequence] = c.assigned_user_id
        custom_by_seq[c.sequence] = c

    # If not saving as DRAFT, ensure every item is assigned to a user (PRD §8.4)
    if not payload.save_as_draft:
        unassigned = [s for s, uid in seq_to_user.items() if not uid]
        if unassigned:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"{len(unassigned)} equipment unit(s) have no assigned user "
                    f"(e.g. unit #{unassigned[0]}). Assign all units or save as Draft."
                ),
            )

    ref_code = _generate_distribution_ref(db)
    prefix = _sanitize_prefix(payload.identifier_prefix, payload.equipment_name)
    now = datetime.now(timezone.utc)
    initial_status = DistributionStatus.DRAFT.value if payload.save_as_draft else DistributionStatus.ACTIVE.value

    dist = Distribution(
        reference_code=ref_code,
        distribution_name=payload.distribution_name.strip(),
        admin_id=principal.user_id,
        equipment_name=payload.equipment_name.strip(),
        equipment_category_id=category.id,
        equipment_description=(payload.equipment_description or "").strip(),
        total_quantity=payload.total_quantity,
        template_version_id=template_version_id,
        distribution_date=payload.distribution_date,
        remarks=(payload.remarks or "").strip(),
        status=initial_status,
    )
    db.add(dist)
    db.flush()

    # 4. Batch build N EquipmentItems + N FeedbackForms for high-volume scalability
    pad_width = max(3, len(str(payload.total_quantity)))
    seen_identifiers: set[str] = set()
    item_rows: list[dict[str, Any]] = []
    form_rows: list[dict[str, Any]] = []

    short_dist_tag = ref_code.replace("DIST-", "D")

    for seq in range(1, payload.total_quantity + 1):
        c_meta = custom_by_seq.get(seq)
        default_ident = f"{prefix}-{short_dist_tag}-{seq:0{pad_width}d}"
        eq_ident = (
            c_meta.equipment_identifier.strip()
            if (c_meta and c_meta.equipment_identifier and c_meta.equipment_identifier.strip())
            else default_ident
        )
        if eq_ident in seen_identifiers:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate equipment identifier '{eq_ident}' within distribution.",
            )
        seen_identifiers.add(eq_ident)

        assigned_uid = seq_to_user.get(seq)
        item_id = str(uuid.uuid4())
        form_id = str(uuid.uuid4())
        form_ref = f"FBF-{short_dist_tag}-{seq:0{pad_width}d}"

        item_rows.append(
            {
                "id": item_id,
                "distribution_id": dist.id,
                "admin_id": principal.user_id,
                "item_sequence": seq,
                "equipment_identifier": eq_ident,
                "serial_number": c_meta.serial_number.strip() if (c_meta and c_meta.serial_number) else None,
                "assigned_user_id": assigned_uid,
                "status": EquipmentItemStatus.ASSIGNED.value if assigned_uid else EquipmentItemStatus.UNASSIGNED.value,
                "created_at": now,
                "updated_at": now,
            }
        )
        form_rows.append(
            {
                "id": form_id,
                "form_reference": form_ref,
                "equipment_item_id": item_id,
                "distribution_id": dist.id,
                "template_version_id": template_version_id,
                "assigned_user_id": assigned_uid,
                "admin_id": principal.user_id,
                "draft_response_json": None,
                "status": FeedbackFormStatus.PENDING.value,
                "created_at": now,
                "updated_at": now,
            }
        )

    db.execute(insert(EquipmentItem), item_rows)
    db.execute(insert(FeedbackForm), form_rows)

    # Auto-notify every User / Sub-User assigned units in this new distribution
    from collections import Counter
    from app.services.notification_service import notify_users

    assigned_counts = Counter(row["assigned_user_id"] for row in item_rows if row["assigned_user_id"])
    for uid, u_cnt in assigned_counts.items():
        if uid == principal.user_id:
            continue
        notify_users(
            db,
            [uid],
            title=f"New Equipment Assigned: {dist.equipment_name}",
            message=f"{principal.full_name} assigned {u_cnt} unit(s) of {dist.equipment_name} ({dist.reference_code}) for feedback.",
            category="ASSIGNMENT",
            sender_user_id=principal.user_id,
            link_path="/user/forms",
            commit=False,
        )

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.user_id,
        action="DISTRIBUTION_CREATED",
        entity_type="Distribution",
        entity_id=dist.id,
        metadata_json={
            "reference_code": dist.reference_code,
            "equipment_name": dist.equipment_name,
            "total_quantity": dist.total_quantity,
            "generated_forms": len(form_rows),
            "template_version_id": template_version_id,
        },
    )
    db.commit()
    return get_distribution_detail(db, principal, dist.id)


def list_distributions(
    db: Session,
    principal: PrincipalContext,
    *,
    admin_filter_id: Optional[str] = None,
    category_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
) -> list[dict[str, Any]]:
    stmt = (
        select(Distribution, EquipmentCategory.name, User.full_name, FormTemplateVersion.version_number, FormTemplate.name)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .join(User, Distribution.admin_id == User.id)
        .join(FormTemplateVersion, Distribution.template_version_id == FormTemplateVersion.id)
        .join(FormTemplate, FormTemplateVersion.template_id == FormTemplate.id)
        .order_by(Distribution.created_at.desc())
    )

    if principal.is_admin:
        stmt = stmt.where(Distribution.admin_id == principal.user_id)
    elif principal.is_super_admin and admin_filter_id:
        stmt = stmt.where(Distribution.admin_id == admin_filter_id)
    elif principal.is_user:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Users cannot access distribution lists.")

    if category_id:
        stmt = stmt.where(Distribution.equipment_category_id == category_id)
    if status_filter:
        stmt = stmt.where(Distribution.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            (Distribution.distribution_name.ilike(term))
            | (Distribution.equipment_name.ilike(term))
            | (Distribution.reference_code.ilike(term))
        )

    rows = db.execute(stmt).all()
    out = []
    for dist, cat_name, admin_name, ver_num, tmpl_name in rows:
        submitted = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        unassigned = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.assigned_user_id.is_(None),
                )
            )
            or 0
        )
        pending = max(0, dist.total_quantity - submitted)
        pct = round((submitted / dist.total_quantity) * 100, 1) if dist.total_quantity > 0 else 0.0

        out.append(
            {
                "id": dist.id,
                "reference_code": dist.reference_code,
                "distribution_name": dist.distribution_name,
                "admin_id": dist.admin_id,
                "admin_name": admin_name,
                "equipment_name": dist.equipment_name,
                "equipment_category_id": dist.equipment_category_id,
                "equipment_category_name": cat_name,
                "equipment_description": dist.equipment_description,
                "total_quantity": dist.total_quantity,
                "submitted_forms": submitted,
                "pending_forms": pending,
                "unassigned_forms": unassigned,
                "completion_percentage": pct,
                "template_version_id": dist.template_version_id,
                "template_name": tmpl_name,
                "template_version_number": ver_num,
                "distribution_date": dist.distribution_date,
                "status": dist.status,
                "created_at": dist.created_at,
            }
        )
    return out


def _get_scoped_distribution_or_404(db: Session, principal: PrincipalContext, distribution_id: str) -> Distribution:
    dist = db.get(Distribution, distribution_id)
    if not dist:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribution not found.")
    if principal.is_admin and dist.admin_id != principal.user_id:
        # Strict Admin isolation
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribution not found.")
    if principal.is_user:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")
    return dist


def get_distribution_detail(
    db: Session,
    principal: PrincipalContext,
    distribution_id: str,
    *,
    item_status_filter: Optional[str] = None,
    assigned_user_filter: Optional[str] = None,
    search_item: Optional[str] = None,
) -> dict[str, Any]:
    dist = _get_scoped_distribution_or_404(db, principal, distribution_id)
    cat = db.get(EquipmentCategory, dist.equipment_category_id)
    adm = db.get(User, dist.admin_id)
    ver = db.get(FormTemplateVersion, dist.template_version_id)
    tmpl = db.get(FormTemplate, ver.template_id) if ver else None

    submitted_count = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
            )
        )
        or 0
    )
    in_progress_count = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status == FeedbackFormStatus.IN_PROGRESS.value,
            )
        )
        or 0
    )
    unassigned_count = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.assigned_user_id.is_(None),
            )
        )
        or 0
    )
    pending_count = max(0, dist.total_quantity - submitted_count)
    pct = round((submitted_count / dist.total_quantity) * 100, 1) if dist.total_quantity > 0 else 0.0

    # Fetch individual items & forms
    items_stmt = (
        select(
            EquipmentItem,
            FeedbackForm,
            User.full_name,
            User.username,
            FeedbackSubmission.id,
            FeedbackSubmission.submitted_at,
            FeedbackSubmission.approval_status,
        )
        .join(FeedbackForm, FeedbackForm.equipment_item_id == EquipmentItem.id)
        .outerjoin(User, EquipmentItem.assigned_user_id == User.id)
        .outerjoin(FeedbackSubmission, FeedbackSubmission.feedback_form_id == FeedbackForm.id)
        .where(EquipmentItem.distribution_id == dist.id)
        .order_by(EquipmentItem.item_sequence.asc())
    )

    if item_status_filter == "OUTSTANDING":
        items_stmt = items_stmt.where(FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value)
    elif item_status_filter:
        items_stmt = items_stmt.where(FeedbackForm.status == item_status_filter)

    if assigned_user_filter:
        items_stmt = items_stmt.where(EquipmentItem.assigned_user_id == assigned_user_filter)

    if search_item:
        t = f"%{search_item.strip()}%"
        items_stmt = items_stmt.where(
            (EquipmentItem.equipment_identifier.ilike(t))
            | (EquipmentItem.serial_number.ilike(t))
            | (FeedbackForm.form_reference.ilike(t))
        )

    rows = db.execute(items_stmt).all()
    items_out = []
    user_breakdown: dict[str, dict[str, Any]] = {}

    for eq_item, fb_form, user_fullname, username, sub_id, sub_at, approval_status in rows:
        uid_key = eq_item.assigned_user_id or "UNASSIGNED"
        if uid_key not in user_breakdown:
            user_breakdown[uid_key] = {
                "user_id": eq_item.assigned_user_id,
                "full_name": user_fullname or "Unassigned",
                "username": username or "-",
                "total": 0,
                "submitted": 0,
                "pending": 0,
            }
        user_breakdown[uid_key]["total"] += 1
        if fb_form.status == FeedbackFormStatus.SUBMITTED.value:
            user_breakdown[uid_key]["submitted"] += 1
        else:
            user_breakdown[uid_key]["pending"] += 1

        items_out.append(
            {
                "equipment_item_id": eq_item.id,
                "item_sequence": eq_item.item_sequence,
                "equipment_identifier": eq_item.equipment_identifier,
                "serial_number": eq_item.serial_number,
                "item_status": eq_item.status,
                "feedback_form_id": fb_form.id,
                "form_reference": fb_form.form_reference,
                "form_status": fb_form.status,
                "assigned_user_id": eq_item.assigned_user_id,
                "assigned_user_name": user_fullname,
                "assigned_username": username,
                "submission_id": sub_id,
                "submitted_at": sub_at,
                "approval_status": approval_status,
            }
        )

    return {
        "id": dist.id,
        "reference_code": dist.reference_code,
        "distribution_name": dist.distribution_name,
        "admin_id": dist.admin_id,
        "admin_name": adm.full_name if adm else "Admin",
        "equipment_name": dist.equipment_name,
        "equipment_category_id": dist.equipment_category_id,
        "equipment_category_name": cat.name if cat else "",
        "equipment_description": dist.equipment_description,
        "total_quantity": dist.total_quantity,
        "total_generated_forms": dist.total_quantity,
        "submitted_forms": submitted_count,
        "in_progress_forms": in_progress_count,
        "pending_forms": pending_count,
        "unassigned_forms": unassigned_count,
        "completion_percentage": pct,
        "template_version_id": dist.template_version_id,
        "template_name": tmpl.name if tmpl else "Template",
        "template_version_number": ver.version_number if ver else 1,
        "distribution_date": dist.distribution_date,
        "remarks": dist.remarks,
        "status": dist.status,
        "created_at": dist.created_at,
        "user_allocations": list(user_breakdown.values()),
        "items": items_out,
    }


def bulk_assign_equipment_items(
    db: Session,
    principal: PrincipalContext,
    distribution_id: str,
    payload: BulkAssignEquipmentRequest,
) -> dict[str, Any]:
    dist = _get_scoped_distribution_or_404(db, principal, distribution_id)
    if not principal.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the owning Admin can assign or reassign equipment items.",
        )
    if dist.status == DistributionStatus.CANCELLED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot reassign items on a cancelled distribution.",
        )

    target_user = _validate_admin_owns_user(db, principal.user_id, payload.user_id)

    stmt = select(EquipmentItem, FeedbackForm).join(
        FeedbackForm, FeedbackForm.equipment_item_id == EquipmentItem.id
    ).where(EquipmentItem.distribution_id == dist.id)

    if payload.equipment_item_ids:
        stmt = stmt.where(EquipmentItem.id.in_(payload.equipment_item_ids))
    elif payload.start_sequence is not None and payload.end_sequence is not None:
        if payload.start_sequence > payload.end_sequence:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Start sequence cannot exceed end sequence.")
        stmt = stmt.where(
            EquipmentItem.item_sequence >= payload.start_sequence,
            EquipmentItem.item_sequence <= payload.end_sequence,
        )
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either equipment_item_ids or start_sequence/end_sequence.",
        )

    pairs = db.execute(stmt).all()
    if not pairs:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No matching equipment items found.")

    reassigned_count = 0
    skipped_submitted = 0
    for eq_item, fb_form in pairs:
        if fb_form.status == FeedbackFormStatus.SUBMITTED.value:
            skipped_submitted += 1
            continue
        eq_item.assigned_user_id = target_user.id
        eq_item.status = EquipmentItemStatus.ASSIGNED.value
        fb_form.assigned_user_id = target_user.id
        # Clear another user's unsaved partial draft if reassigned
        fb_form.draft_response_json = None
        fb_form.status = FeedbackFormStatus.PENDING.value
        reassigned_count += 1

    if reassigned_count == 0 and skipped_submitted > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected equipment items already have locked final submissions and cannot be reassigned.",
        )

    # Auto-promote DRAFT distribution to ACTIVE if all items now have assigned users
    if dist.status == DistributionStatus.DRAFT.value:
        remaining_unassigned = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.assigned_user_id.is_(None),
                )
            )
            or 0
        )
        if remaining_unassigned == 0:
            dist.status = DistributionStatus.ACTIVE.value

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.user_id,
        action="EQUIPMENT_BULK_ASSIGNED",
        entity_type="Distribution",
        entity_id=dist.id,
        metadata_json={
            "assigned_to_user_id": target_user.id,
            "assigned_to_username": target_user.username,
            "reassigned_count": reassigned_count,
            "skipped_submitted": skipped_submitted,
        },
    )
    db.commit()
    return {
        "reassigned_count": reassigned_count,
        "skipped_submitted": skipped_submitted,
        "distribution_status": dist.status,
    }


def update_equipment_item_meta(
    db: Session,
    principal: PrincipalContext,
    equipment_item_id: str,
    payload: UpdateEquipmentItemMetaRequest,
) -> dict[str, Any]:
    if not principal.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owning Admin may update equipment items.")

    eq_item = db.get(EquipmentItem, equipment_item_id)
    if not eq_item or eq_item.admin_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Equipment item not found.")

    fb_form = db.scalar(select(FeedbackForm).where(FeedbackForm.equipment_item_id == eq_item.id))
    if not fb_form:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Associated feedback form not found.")

    if fb_form.status == FeedbackFormStatus.SUBMITTED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Equipment item feedback has already been submitted and locked.",
        )

    if payload.serial_number is not None:
        eq_item.serial_number = payload.serial_number.strip() or None

    if payload.assigned_user_id is not None:
        target_user = _validate_admin_owns_user(db, principal.user_id, payload.assigned_user_id)
        if eq_item.assigned_user_id != target_user.id:
            eq_item.assigned_user_id = target_user.id
            eq_item.status = EquipmentItemStatus.ASSIGNED.value
            fb_form.assigned_user_id = target_user.id
            fb_form.draft_response_json = None
            fb_form.status = FeedbackFormStatus.PENDING.value

    db.commit()
    return {"id": eq_item.id, "serial_number": eq_item.serial_number, "assigned_user_id": eq_item.assigned_user_id}


def update_distribution_status(
    db: Session, principal: PrincipalContext, distribution_id: str, desired_status: str
) -> dict[str, Any]:
    dist = _get_scoped_distribution_or_404(db, principal, distribution_id)
    if not principal.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owning Admin may change distribution status.")

    if desired_status == DistributionStatus.ACTIVE.value:
        unassigned = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.assigned_user_id.is_(None),
                )
            )
            or 0
        )
        if unassigned > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Assign all {unassigned} remaining unassigned equipment items before activating.",
            )
        dist.status = DistributionStatus.ACTIVE.value
        sync_distribution_derived_status(db, dist)
    elif desired_status == DistributionStatus.CANCELLED.value:
        dist.status = DistributionStatus.CANCELLED.value
    elif desired_status == DistributionStatus.DRAFT.value:
        submitted = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        if submitted > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot revert to Draft after submissions have been recorded.",
            )
        dist.status = DistributionStatus.DRAFT.value

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=principal.user_id,
        action="DISTRIBUTION_STATUS_CHANGED",
        entity_type="Distribution",
        entity_id=dist.id,
        metadata_json={"status": dist.status},
    )
    db.commit()
    return {"id": dist.id, "status": dist.status}


def list_equipment_inventory(
    db: Session,
    principal: PrincipalContext,
    *,
    admin_filter_id: Optional[str] = None,
    category_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = (
        select(
            EquipmentItem,
            FeedbackForm,
            Distribution.reference_code,
            Distribution.equipment_name,
            EquipmentCategory.name,
            User.full_name,
            User.username,
            User.parent_user_id,
            FeedbackSubmission.approval_status,
            FeedbackSubmission.submitted_at,
        )
        .join(FeedbackForm, FeedbackForm.equipment_item_id == EquipmentItem.id)
        .join(Distribution, EquipmentItem.distribution_id == Distribution.id)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .outerjoin(User, EquipmentItem.assigned_user_id == User.id)
        .outerjoin(FeedbackSubmission, FeedbackSubmission.feedback_form_id == FeedbackForm.id)
        .order_by(Distribution.created_at.desc(), EquipmentItem.item_sequence.asc())
    )

    if principal.is_admin:
        stmt = stmt.where(EquipmentItem.admin_id == principal.user_id)
    elif principal.is_super_admin and admin_filter_id:
        stmt = stmt.where(EquipmentItem.admin_id == admin_filter_id)
    elif principal.is_user:
        stmt = stmt.where(EquipmentItem.assigned_user_id == principal.user_id)

    if category_id:
        stmt = stmt.where(Distribution.equipment_category_id == category_id)
    if distribution_id:
        stmt = stmt.where(EquipmentItem.distribution_id == distribution_id)
    if status_filter == "OUTSTANDING":
        stmt = stmt.where(FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value)
    elif status_filter:
        stmt = stmt.where(FeedbackForm.status == status_filter)
    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            (EquipmentItem.equipment_identifier.ilike(term))
            | (EquipmentItem.serial_number.ilike(term))
            | (Distribution.equipment_name.ilike(term))
        )

    rows = db.execute(stmt.offset(offset).limit(min(limit, 500))).all()
    items = []
    for eq, form, dist_ref, eq_name, cat_name, u_name, u_username, u_parent_id, approval_status, sub_at in rows:
        items.append(
            {
                "equipment_item_id": eq.id,
                "item_sequence": eq.item_sequence,
                "equipment_identifier": eq.equipment_identifier,
                "serial_number": eq.serial_number,
                "equipment_name": eq_name,
                "category_name": cat_name,
                "distribution_id": eq.distribution_id,
                "distribution_reference": dist_ref,
                "feedback_form_id": form.id,
                "form_reference": form.form_reference,
                "form_status": form.status,
                "approval_status": approval_status,
                "submitted_at": sub_at,
                "assigned_user_id": eq.assigned_user_id,
                "assigned_user_name": u_name,
                "assigned_username": u_username,
                "assigned_user_parent_id": u_parent_id,
                "admin_id": eq.admin_id,
            }
        )
    return {"items": items, "limit": limit, "offset": offset}
