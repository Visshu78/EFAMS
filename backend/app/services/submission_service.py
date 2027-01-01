from datetime import date, datetime, timezone
from typing import Any, Dict, Optional
from fastapi import HTTPException, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.core.security import compute_submission_integrity_hash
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
    SubmissionSourceMode,
    User,
)
from app.services.activity_service import log_activity
from app.services.distribution_service import sync_distribution_derived_status


def validate_response_against_schema(
    schema_json: Dict[str, Any],
    response_json: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Validates user-submitted response payload strictly against the immutable
    FormTemplateVersion.schema_json for all 7 configurable sections.
    """
    sections_schema = schema_json.get("sections", [])
    raw_sections = response_json.get("sections", {}) if isinstance(response_json, dict) else {}
    if not isinstance(raw_sections, dict):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid response_json.sections structure.")

    errors: list[str] = []
    normalized_sections: Dict[str, Any] = {}

    for sec in sections_schema:
        sec_id = sec["id"]
        sec_title = sec["title"]
        sec_kind = sec["kind"]
        sec_required = bool(sec.get("required", True))
        sec_data = raw_sections.get(sec_id, {}) or {}

        if sec_kind == "FIELD_GROUP":
            norm_fields: Dict[str, Any] = {}
            for fld in sec.get("fields", []):
                fid = fld["id"]
                flabel = fld["label"]
                freq = sec_required and bool(fld.get("required", True))
                ftype = fld["field_type"]
                val = sec_data.get(fid) if isinstance(sec_data, dict) else None

                is_empty = val is None or (isinstance(val, str) and val.strip() == "")
                if freq and is_empty:
                    errors.append(f"[{sec_title}] '{flabel}' is mandatory.")
                    continue

                if not is_empty:
                    if ftype == "number":
                        try:
                            num_val = float(val)
                            norm_fields[fid] = int(num_val) if num_val.is_integer() else num_val
                        except (ValueError, TypeError):
                            errors.append(f"[{sec_title}] '{flabel}' must be a valid number.")
                    elif ftype in ("dropdown", "radio", "binary"):
                        str_val = str(val).strip()
                        allowed = [o.strip() for o in fld.get("options", []) if o.strip()]
                        if allowed and str_val not in allowed:
                            errors.append(f"[{sec_title}] '{flabel}' has invalid option '{str_val}'.")
                        else:
                            norm_fields[fid] = str_val
                    else:
                        norm_fields[fid] = str(val).strip()
                else:
                    norm_fields[fid] = ""
            normalized_sections[sec_id] = norm_fields

        elif sec_kind == "LONG_TEXT":
            if isinstance(sec_data, str):
                txt = sec_data.strip()
            elif isinstance(sec_data, dict):
                txt = str(sec_data.get("text", "") or "").strip()
            else:
                txt = ""

            if sec_required and not txt:
                errors.append(f"[{sec_title}] Response text is mandatory.")
            max_len = int(sec.get("max_length") or 4000)
            if len(txt) > max_len:
                errors.append(f"[{sec_title}] Exceeds maximum length of {max_len} characters.")
            normalized_sections[sec_id] = {"text": txt}

        elif sec_kind == "DYNAMIC_TABLE":
            raw_cells = sec_data.get("cells", {}) if isinstance(sec_data, dict) else {}
            if not isinstance(raw_cells, dict):
                raw_cells = {}
            norm_cells: Dict[str, Dict[str, Any]] = {}
            defined_rows = sec.get("rows", [])
            defined_cols = sec.get("columns", [])

            if defined_rows:
                for row in defined_rows:
                    rid = row["id"]
                    rlabel = row["label"]
                    rreq = bool(row.get("required", True))
                    row_input = raw_cells.get(rid, {}) if isinstance(raw_cells.get(rid), dict) else {}
                    norm_cells[rid] = {}

                    for col in defined_cols:
                        cid = col["id"]
                        cheader = col["header"]
                        creq = sec_required and rreq and bool(col.get("required", True))
                        ctype = col["input_type"]
                        cval = row_input.get(cid)
                        c_empty = cval is None or (isinstance(cval, str) and cval.strip() == "")

                        if creq and c_empty:
                            errors.append(f"[{sec_title}] Row '{rlabel}' -> '{cheader}' is mandatory.")
                            norm_cells[rid][cid] = ""
                            continue

                        if not c_empty:
                            if ctype == "number":
                                try:
                                    num_v = float(cval)
                                    norm_cells[rid][cid] = int(num_v) if num_v.is_integer() else num_v
                                except (ValueError, TypeError):
                                    errors.append(f"[{sec_title}] Row '{rlabel}' -> '{cheader}' must be numeric.")
                            elif ctype == "dropdown":
                                s_v = str(cval).strip()
                                allowed_opts = [o.strip() for o in col.get("options", []) if o.strip()]
                                if allowed_opts and s_v not in allowed_opts:
                                    errors.append(
                                        f"[{sec_title}] Row '{rlabel}' -> '{cheader}' has invalid option '{s_v}'."
                                    )
                                else:
                                    norm_cells[rid][cid] = s_v
                            else:
                                norm_cells[rid][cid] = str(cval).strip()
                        else:
                            norm_cells[rid][cid] = ""
            else:
                # Open table (no pre-defined fixed rows): validate user-supplied open rows
                first_col_hdr = (sec.get("row_header_label") or "").strip()
                effective_cols = (
                    [
                        {
                            "id": "__row_label__",
                            "header": first_col_hdr,
                            "input_type": "short_text",
                            "options": [],
                        }
                    ]
                    if first_col_hdr
                    else []
                ) + list(defined_cols)

                for idx_row, (rid, row_input) in enumerate(raw_cells.items(), start=1):
                    if not isinstance(row_input, dict):
                        continue
                    has_any_val = any(
                        row_input.get(col["id"]) is not None
                        and str(row_input.get(col["id"])).strip() != ""
                        for col in effective_cols
                    )
                    if not has_any_val:
                        continue
                    norm_row: Dict[str, Any] = {}
                    for col in effective_cols:
                        cid = col["id"]
                        cheader = col["header"]
                        ctype = col["input_type"]
                        cval = row_input.get(cid)
                        c_empty = cval is None or (isinstance(cval, str) and cval.strip() == "")
                        if not c_empty:
                            if ctype == "number":
                                try:
                                    num_v = float(cval)
                                    norm_row[cid] = int(num_v) if num_v.is_integer() else num_v
                                except (ValueError, TypeError):
                                    errors.append(f"[{sec_title}] Row {idx_row} -> '{cheader}' must be numeric.")
                            elif ctype == "dropdown":
                                s_v = str(cval).strip()
                                allowed_opts = [o.strip() for o in col.get("options", []) if o.strip()]
                                if allowed_opts and s_v not in allowed_opts:
                                    errors.append(
                                        f"[{sec_title}] Row {idx_row} -> '{cheader}' has invalid option '{s_v}'."
                                    )
                                else:
                                    norm_row[cid] = s_v
                            else:
                                norm_row[cid] = str(cval).strip()
                        else:
                            norm_row[cid] = ""
                    norm_cells[str(rid)] = norm_row

                if sec_required and len(norm_cells) == 0:
                    errors.append(f"[{sec_title}] Please fill at least one row.")

            normalized_sections[sec_id] = {"cells": norm_cells}

        elif sec_kind == "RATING_MATRIX":
            raw_ratings = sec_data.get("ratings", {}) if isinstance(sec_data, dict) else {}
            if not isinstance(raw_ratings, dict):
                raw_ratings = {}
            norm_ratings: Dict[str, Optional[int]] = {}

            for param in sec.get("parameters", []):
                pid = param["id"]
                plabel = param["label"]
                preq = sec_required and bool(param.get("required", True))
                rval = raw_ratings.get(pid)

                if rval is None or (isinstance(rval, str) and rval.strip() == ""):
                    if preq:
                        errors.append(f"[{sec_title}] Rating for '{plabel}' (1-5) is mandatory.")
                    norm_ratings[pid] = None
                    continue

                try:
                    # Reject booleans or non-integer floats
                    if isinstance(rval, bool):
                        raise ValueError("bool not rating")
                    int_rating = int(rval)
                    if str(rval).strip() != str(int_rating) and float(rval) != int_rating:
                        raise ValueError("non-int")
                    if int_rating < 1 or int_rating > 5:
                        errors.append(f"[{sec_title}] Rating for '{plabel}' must be between 1 and 5 (got {int_rating}).")
                    else:
                        norm_ratings[pid] = int_rating
                except (ValueError, TypeError):
                    errors.append(f"[{sec_title}] Rating for '{plabel}' must be an integer from 1 to 5.")

            normalized_sections[sec_id] = {"ratings": norm_ratings}

    if errors:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"message": "Form validation failed.", "errors": errors},
        )

    return {"sections": normalized_sections}


# =========================================================
# USER WORKFLOW: LIST, OPEN, SAVE DRAFT, FINAL SUBMIT
# =========================================================

def list_user_assigned_forms(
    db: Session,
    principal: PrincipalContext,
    *,
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    sort_order: str = "desc",
) -> list[dict[str, Any]]:
    if not (principal.is_user or principal.is_admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Endpoint reserved for User and Admin roles.")

    stmt = (
        select(
            FeedbackForm,
            EquipmentItem,
            Distribution,
            EquipmentCategory.name,
            FormTemplateVersion.version_number,
            FormTemplate.name,
            FeedbackSubmission.id,
            FeedbackSubmission.submission_reference,
            FeedbackSubmission.submitted_at,
            FeedbackSubmission.approval_status,
        )
        .join(EquipmentItem, FeedbackForm.equipment_item_id == EquipmentItem.id)
        .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .join(FormTemplateVersion, FeedbackForm.template_version_id == FormTemplateVersion.id)
        .join(FormTemplate, FormTemplateVersion.template_id == FormTemplate.id)
        .outerjoin(FeedbackSubmission, FeedbackSubmission.feedback_form_id == FeedbackForm.id)
        .where(
            FeedbackForm.assigned_user_id == principal.user_id,
            Distribution.status.not_in([DistributionStatus.DRAFT.value, DistributionStatus.CANCELLED.value]),
        )
    )

    if status_filter == "PENDING_ALL":
        stmt = stmt.where(FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value)
    elif status_filter:
        stmt = stmt.where(FeedbackForm.status == status_filter)

    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            (Distribution.equipment_name.ilike(term))
            | (EquipmentItem.equipment_identifier.ilike(term))
            | (EquipmentItem.serial_number.ilike(term))
            | (Distribution.reference_code.ilike(term))
        )

    if sort_order == "asc":
        stmt = stmt.order_by(FeedbackForm.created_at.asc(), EquipmentItem.item_sequence.asc())
    else:
        stmt = stmt.order_by(FeedbackForm.created_at.desc(), EquipmentItem.item_sequence.asc())

    rows = db.execute(stmt).all()
    out = []
    for form, item, dist, cat_name, ver_num, tmpl_name, sub_id, sub_ref, sub_at, approval_status in rows:
        out.append(
            {
                "feedback_form_id": form.id,
                "form_reference": form.form_reference,
                "status": form.status,
                "approval_status": approval_status,
                "can_pull_back": bool(sub_id and (approval_status or "PENDING_APPROVAL") == "PENDING_APPROVAL"),
                "review_remarks": form.review_remarks,
                "equipment_item_id": item.id,
                "item_sequence": item.item_sequence,
                "equipment_identifier": item.equipment_identifier,
                "serial_number": item.serial_number,
                "equipment_name": dist.equipment_name,
                "equipment_description": dist.equipment_description,
                "category_name": cat_name,
                "distribution_id": dist.id,
                "distribution_reference": dist.reference_code,
                "distribution_name": dist.distribution_name,
                "assigned_date": dist.distribution_date,
                "created_at": form.created_at,
                "template_name": tmpl_name,
                "template_version_number": ver_num,
                "submission_id": sub_id,
                "submission_reference": sub_ref,
                "submitted_at": sub_at,
            }
        )
    return out


def get_feedback_form_for_filling(
    db: Session, principal: PrincipalContext, feedback_form_id: str
) -> dict[str, Any]:
    form = db.get(FeedbackForm, feedback_form_id)
    if not form:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")

    # Enforce strict ownership based on role
    if principal.is_user and form.assigned_user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")
    if principal.is_admin and form.admin_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")

    dist = db.get(Distribution, form.distribution_id)
    if not dist:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distribution not found.")
    if principal.is_user and dist.status in (DistributionStatus.DRAFT.value, DistributionStatus.CANCELLED.value):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This distribution is not currently active.")

    item = db.get(EquipmentItem, form.equipment_item_id)
    cat = db.get(EquipmentCategory, dist.equipment_category_id)
    ver = db.get(FormTemplateVersion, form.template_version_id)
    tmpl = db.get(FormTemplate, ver.template_id) if ver else None
    sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == form.id))
    assigned_user = db.get(User, form.assigned_user_id) if form.assigned_user_id else None

    reviewer = db.get(User, sub.reviewed_by) if (sub and sub.reviewed_by) else None
    approval_status = sub.approval_status if sub else None
    can_pull_back = bool(
        sub
        and form.assigned_user_id == principal.user_id
        and (approval_status or "PENDING_APPROVAL") == "PENDING_APPROVAL"
    )
    can_review = bool(
        sub
        and (approval_status or "PENDING_APPROVAL") == "PENDING_APPROVAL"
        and (principal.is_super_admin or (principal.is_admin and form.admin_id == principal.user_id))
    )

    return {
        "feedback_form_id": form.id,
        "form_reference": form.form_reference,
        "status": form.status,
        "is_locked": form.status == FeedbackFormStatus.SUBMITTED.value or sub is not None,
        "can_pull_back": can_pull_back,
        "can_review": can_review,
        "review_remarks": form.review_remarks,
        "equipment": {
            "id": item.id if item else "",
            "equipment_name": dist.equipment_name,
            "equipment_identifier": item.equipment_identifier if item else "",
            "serial_number": item.serial_number if item else None,
            "category_name": cat.name if cat else "",
            "description": dist.equipment_description,
        },
        "distribution": {
            "id": dist.id,
            "reference_code": dist.reference_code,
            "distribution_name": dist.distribution_name,
            "distribution_date": dist.distribution_date,
        },
        "assigned_user": {
            "id": assigned_user.id,
            "full_name": assigned_user.full_name,
            "username": assigned_user.username,
        }
        if assigned_user
        else None,
        "template_version": {
            "id": ver.id if ver else "",
            "template_name": tmpl.name if tmpl else "Assessment Form",
            "version_number": ver.version_number if ver else 1,
            "schema_json": ver.schema_json if ver else {"sections": []},
        },
        "draft_response_json": form.draft_response_json,
        "submission": {
            "id": sub.id,
            "submission_reference": sub.submission_reference,
            "response_json": sub.response_json,
            "integrity_checksum": sub.integrity_checksum,
            "approval_status": sub.approval_status or "PENDING_APPROVAL",
            "reviewed_by_name": reviewer.full_name if reviewer else None,
            "reviewed_at": sub.reviewed_at,
            "review_remarks": sub.review_remarks,
            "submitted_at": sub.submitted_at,
        }
        if sub
        else None,
    }


def save_feedback_draft(
    db: Session,
    principal: PrincipalContext,
    feedback_form_id: str,
    response_json: Dict[str, Any],
) -> dict[str, Any]:
    if not (principal.is_user or principal.is_admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only assigned Users or Admins can fill feedback forms.")

    form = db.get(FeedbackForm, feedback_form_id)
    if not form or form.assigned_user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")

    if form.status == FeedbackFormStatus.SUBMITTED.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Feedback has already been finalized and permanently locked.",
        )

    existing_sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == form.id))
    if existing_sub:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Feedback submission is permanently locked.",
        )

    dist = db.get(Distribution, form.distribution_id)
    if not dist or dist.status in (DistributionStatus.DRAFT.value, DistributionStatus.CANCELLED.value):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Distribution is not active.")

    item = db.get(EquipmentItem, form.equipment_item_id)
    form.draft_response_json = response_json
    form.status = FeedbackFormStatus.IN_PROGRESS.value
    if item:
        item.status = EquipmentItemStatus.IN_PROGRESS.value

    db.flush()
    sync_distribution_derived_status(db, dist)
    db.commit()
    return {"feedback_form_id": form.id, "status": form.status, "saved_at": datetime.now(timezone.utc)}


def submit_final_feedback(
    db: Session,
    principal: PrincipalContext,
    feedback_form_id: str,
    response_json: Dict[str, Any],
    confirm_final_lock: bool,
    ip_address: Optional[str] = None,
    source_mode: str = SubmissionSourceMode.DIGITAL.value,
) -> dict[str, Any]:
    if not (principal.is_user or principal.is_admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only assigned Users or Admins can submit feedback forms.")

    if not confirm_final_lock:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You must confirm final submission locking before submitting.",
        )

    form = db.get(FeedbackForm, feedback_form_id)
    if not form or form.assigned_user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")

    # Immutability & Duplicate Prevention Check (PRD §9.4 & §15.3)
    existing_sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == form.id))
    if form.status == FeedbackFormStatus.SUBMITTED.value or existing_sub is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This feedback form has already been submitted and is permanently locked against modification.",
        )

    dist = db.get(Distribution, form.distribution_id)
    if not dist or dist.status in (DistributionStatus.DRAFT.value, DistributionStatus.CANCELLED.value):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Distribution is not active.")

    ver = db.get(FormTemplateVersion, form.template_version_id)
    if not ver:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Template version missing.")

    # Strictly validate against immutable FormTemplateVersion schema
    normalized_payload = validate_response_against_schema(ver.schema_json, response_json)

    now_utc = datetime.now(timezone.utc)
    checksum = compute_submission_integrity_hash(
        feedback_form_id=form.id,
        equipment_item_id=form.equipment_item_id,
        submitted_by=principal.user_id,
        template_version_id=ver.id,
        response_json=normalized_payload,
        submitted_at_iso=now_utc.isoformat(),
    )

    sub_count = (db.scalar(select(func.count(FeedbackSubmission.id))) or 0) + 1
    sub_ref = f"SUB-{now_utc.year}-{sub_count:05d}"
    while db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.submission_reference == sub_ref)):
        sub_count += 1
        sub_ref = f"SUB-{now_utc.year}-{sub_count:05d}"

    submission = FeedbackSubmission(
        submission_reference=sub_ref,
        feedback_form_id=form.id,
        equipment_item_id=form.equipment_item_id,
        distribution_id=dist.id,
        admin_id=form.admin_id,
        submitted_by=principal.user_id,
        template_version_id=ver.id,
        response_json=normalized_payload,
        source_mode=source_mode,
        integrity_checksum=checksum,
        submitted_at=now_utc,
        created_at=now_utc,
    )
    db.add(submission)

    # Lock FeedbackForm and EquipmentItem (Pending Admin Approval)
    form.status = FeedbackFormStatus.SUBMITTED.value
    form.draft_response_json = None
    form.review_remarks = None
    item = db.get(EquipmentItem, form.equipment_item_id)
    if item:
        item.status = EquipmentItemStatus.SUBMITTED.value

    db.flush()
    sync_distribution_derived_status(db, dist)

    # Auto-notify owning Admin when a User/Sub-User submits locked feedback
    if form.admin_id and form.admin_id != principal.user_id:
        from app.services.notification_service import notify_users

        notify_users(
            db,
            [form.admin_id],
            title=f"Feedback Submitted: {dist.equipment_name}",
            message=f"{principal.full_name} submitted locked feedback for {item.equipment_identifier if item else dist.equipment_name} ({sub_ref}).",
            category="SUBMISSION",
            sender_user_id=principal.user_id,
            link_path=f"/admin/distributions/{dist.id}",
            commit=False,
        )

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=form.admin_id,
        action="FEEDBACK_SUBMITTED",
        entity_type="FeedbackSubmission",
        entity_id=sub_ref,
        ip_address=ip_address,
        metadata_json={
            "feedback_form_id": form.id,
            "equipment_item_id": form.equipment_item_id,
            "equipment_identifier": item.equipment_identifier if item else "",
            "distribution_id": dist.id,
            "integrity_checksum": checksum[:16],
        },
    )
    db.commit()
    db.refresh(submission)

    return {
        "submission_id": submission.id,
        "submission_reference": submission.submission_reference,
        "feedback_form_id": form.id,
        "status": form.status,
        "integrity_checksum": submission.integrity_checksum,
        "submitted_at": submission.submitted_at,
    }


# =========================================================
# ADMIN & SUPER ADMIN FEEDBACK MANAGEMENT EXPLORER (PRD §10)
# =========================================================

def list_feedback_records(
    db: Session,
    principal: PrincipalContext,
    *,
    admin_filter_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    category_id: Optional[str] = None,
    user_id: Optional[str] = None,
    template_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    search: Optional[str] = None,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    if principal.is_user:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")

    AdminAlias = User.__table__.alias("admin_u")
    AssignedAlias = User.__table__.alias("assigned_u")

    stmt = (
        select(
            FeedbackForm,
            EquipmentItem,
            Distribution,
            EquipmentCategory.name.label("cat_name"),
            FormTemplateVersion.version_number,
            FormTemplate.id.label("tmpl_id"),
            FormTemplate.name.label("tmpl_name"),
            AdminAlias.c.full_name.label("admin_name"),
            AssignedAlias.c.full_name.label("user_name"),
            AssignedAlias.c.username.label("user_username"),
            FeedbackSubmission.id.label("sub_id"),
            FeedbackSubmission.submission_reference,
            FeedbackSubmission.submitted_at,
            FeedbackSubmission.integrity_checksum,
            FeedbackSubmission.approval_status,
            FeedbackSubmission.review_remarks.label("sub_review_remarks"),
        )
        .join(EquipmentItem, FeedbackForm.equipment_item_id == EquipmentItem.id)
        .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .join(FormTemplateVersion, FeedbackForm.template_version_id == FormTemplateVersion.id)
        .join(FormTemplate, FormTemplateVersion.template_id == FormTemplate.id)
        .join(AdminAlias, FeedbackForm.admin_id == AdminAlias.c.id)
        .outerjoin(AssignedAlias, FeedbackForm.assigned_user_id == AssignedAlias.c.id)
        .outerjoin(FeedbackSubmission, FeedbackSubmission.feedback_form_id == FeedbackForm.id)
    )

    if principal.is_admin:
        stmt = stmt.where(FeedbackForm.admin_id == principal.user_id)
    elif principal.is_super_admin and admin_filter_id:
        stmt = stmt.where(FeedbackForm.admin_id == admin_filter_id)

    if distribution_id:
        stmt = stmt.where(FeedbackForm.distribution_id == distribution_id)
    if category_id:
        stmt = stmt.where(Distribution.equipment_category_id == category_id)
    if user_id:
        stmt = stmt.where(FeedbackForm.assigned_user_id == user_id)
    if template_id:
        stmt = stmt.where(FormTemplate.id == template_id)

    if status_filter == "OUTSTANDING":
        stmt = stmt.where(FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value)
    elif status_filter:
        stmt = stmt.where(FeedbackForm.status == status_filter)

    if date_from:
        start_dt = datetime.combine(date_from, datetime.min.time(), tzinfo=timezone.utc)
        stmt = stmt.where(FeedbackSubmission.submitted_at >= start_dt)
    if date_to:
        end_dt = datetime.combine(date_to, datetime.max.time(), tzinfo=timezone.utc)
        stmt = stmt.where(FeedbackSubmission.submitted_at <= end_dt)

    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            (Distribution.equipment_name.ilike(term))
            | (EquipmentItem.equipment_identifier.ilike(term))
            | (EquipmentItem.serial_number.ilike(term))
            | (FeedbackSubmission.submission_reference.ilike(term))
            | (FeedbackForm.form_reference.ilike(term))
        )

    stmt = stmt.order_by(desc(FeedbackSubmission.submitted_at), desc(FeedbackForm.created_at))
    rows = db.execute(stmt.offset(offset).limit(min(limit, 1000))).all()

    items = []
    for r in rows:
        form = r[0]
        eq = r[1]
        dist = r[2]
        items.append(
            {
                "feedback_form_id": form.id,
                "form_reference": form.form_reference,
                "status": form.status,
                "submission_id": r.sub_id,
                "submission_reference": r.submission_reference,
                "submitted_at": r.submitted_at,
                "integrity_checksum": r.integrity_checksum,
                "approval_status": r.approval_status,
                "review_remarks": r.sub_review_remarks,
                "equipment_item_id": eq.id,
                "equipment_identifier": eq.equipment_identifier,
                "serial_number": eq.serial_number,
                "equipment_name": dist.equipment_name,
                "category_id": dist.equipment_category_id,
                "category_name": r.cat_name,
                "distribution_id": dist.id,
                "distribution_reference": dist.reference_code,
                "distribution_name": dist.distribution_name,
                "template_id": r.tmpl_id,
                "template_name": r.tmpl_name,
                "template_version_number": r.version_number,
                "admin_id": form.admin_id,
                "admin_name": r.admin_name,
                "assigned_user_id": form.assigned_user_id,
                "assigned_user_name": r.user_name,
                "assigned_username": r.user_username,
            }
        )

    return {"items": items, "limit": limit, "offset": offset}


def get_submission_detail(
    db: Session, principal: PrincipalContext, submission_or_form_id: str
) -> dict[str, Any]:
    # Accept either FeedbackSubmission.id or FeedbackForm.id seamlessly
    sub = db.get(FeedbackSubmission, submission_or_form_id)
    if sub:
        return get_feedback_form_for_filling(db, principal, sub.feedback_form_id)
    return get_feedback_form_for_filling(db, principal, submission_or_form_id)


def pull_back_submitted_feedback(
    db: Session,
    principal: PrincipalContext,
    feedback_form_id: str,
    *,
    ip_address: Optional[str] = None,
) -> dict[str, Any]:
    """
    Allows the assigned User / Sub-User (or Admin filling own form) to pull back a
    submitted form for editing ONLY while it is still PENDING_APPROVAL by Admin.
    """
    form = db.get(FeedbackForm, feedback_form_id)
    if not form or form.assigned_user_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")

    sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == form.id))
    if not sub:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This form has not been submitted yet.",
        )
    if (sub.approval_status or "PENDING_APPROVAL") == "APPROVED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot pull back: this submission has already been approved by the Admin.",
        )

    dist = db.get(Distribution, form.distribution_id)
    item = db.get(EquipmentItem, form.equipment_item_id)
    prev_ref = sub.submission_reference

    # Restore submitted answers back into editable draft
    form.draft_response_json = sub.response_json
    form.status = FeedbackFormStatus.IN_PROGRESS.value
    if item:
        item.status = EquipmentItemStatus.ASSIGNED.value

    db.delete(sub)
    db.flush()
    if dist:
        sync_distribution_derived_status(db, dist)

    if form.admin_id and form.admin_id != principal.user_id:
        from app.services.notification_service import notify_users

        notify_users(
            db,
            [form.admin_id],
            title=f"Form Pulled Back: {dist.equipment_name if dist else form.form_reference}",
            message=f"{principal.full_name} pulled back {item.equipment_identifier if item else form.form_reference} ({prev_ref}) for revision.",
            category="INFO",
            sender_user_id=principal.user_id,
            link_path=f"/admin/distributions/{dist.id}" if dist else "/admin/submissions",
            commit=False,
        )

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=form.admin_id,
        action="FEEDBACK_PULLED_BACK",
        entity_type="FeedbackForm",
        entity_id=form.id,
        ip_address=ip_address,
        metadata_json={
            "previous_submission_reference": prev_ref,
            "equipment_identifier": item.equipment_identifier if item else "",
        },
    )
    db.commit()
    return {
        "feedback_form_id": form.id,
        "status": form.status,
        "message": "Form pulled back to editable draft. Make your edits and resubmit when ready.",
    }


def review_submitted_feedback(
    db: Session,
    principal: PrincipalContext,
    submission_or_form_id: str,
    *,
    decision: str,
    remarks: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> dict[str, Any]:
    """
    Allows the owning Admin (or Super Admin) to APPROVE or REJECT a submitted feedback form.
    - APPROVE: permanently locks the submission (disables User pull-back) and notifies User.
    - REJECT: returns the form to editable draft (IN_PROGRESS) with review_remarks and notifies User.
    """
    if not (principal.is_admin or principal.is_super_admin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can approve or reject submissions.")

    sub = db.get(FeedbackSubmission, submission_or_form_id)
    if not sub:
        sub = db.scalar(select(FeedbackSubmission).where(FeedbackSubmission.feedback_form_id == submission_or_form_id))
    if not sub:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submitted feedback record not found.")

    form = db.get(FeedbackForm, sub.feedback_form_id)
    if not form:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Feedback form not found.")
    if principal.is_admin and form.admin_id != principal.user_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Submission not found in your scope.")

    if (sub.approval_status or "PENDING_APPROVAL") == "APPROVED":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This submission is already approved.")

    dist = db.get(Distribution, form.distribution_id)
    item = db.get(EquipmentItem, form.equipment_item_id)
    clean_remarks = (remarks or "").strip()[:1000] or None
    now_utc = datetime.now(timezone.utc)
    eq_label = item.equipment_identifier if item else (dist.equipment_name if dist else form.form_reference)

    from app.services.notification_service import notify_users

    if decision == "APPROVE":
        sub.approval_status = "APPROVED"
        sub.reviewed_by = principal.user_id
        sub.reviewed_at = now_utc
        sub.review_remarks = clean_remarks
        form.review_remarks = None

        if form.assigned_user_id and form.assigned_user_id != principal.user_id:
            notify_users(
                db,
                [form.assigned_user_id],
                title=f"Feedback Approved: {eq_label}",
                message=f"{principal.full_name} approved your submission ({sub.submission_reference})."
                + (f" Note: {clean_remarks}" if clean_remarks else ""),
                category="INFO",
                sender_user_id=principal.user_id,
                link_path=f"/user/forms/{form.id}",
                commit=False,
            )

        log_activity(
            db,
            actor_id=principal.user_id,
            actor_role=principal.role.value,
            admin_scope_id=form.admin_id,
            action="FEEDBACK_APPROVED",
            entity_type="FeedbackSubmission",
            entity_id=sub.submission_reference,
            ip_address=ip_address,
            metadata_json={"equipment_identifier": eq_label, "remarks": clean_remarks or ""},
        )
        db.commit()
        return {
            "feedback_form_id": form.id,
            "submission_id": sub.id,
            "approval_status": "APPROVED",
            "message": "Submission approved and permanently locked.",
        }

    # REJECT -> Return to User as editable draft
    prev_ref = sub.submission_reference
    form.draft_response_json = sub.response_json
    form.status = FeedbackFormStatus.IN_PROGRESS.value
    form.review_remarks = clean_remarks or "Returned by Admin for revision."
    if item:
        item.status = EquipmentItemStatus.ASSIGNED.value

    db.delete(sub)
    db.flush()
    if dist:
        sync_distribution_derived_status(db, dist)

    if form.assigned_user_id and form.assigned_user_id != principal.user_id:
        notify_users(
            db,
            [form.assigned_user_id],
            title=f"Feedback Returned for Revision: {eq_label}",
            message=f"{principal.full_name} rejected submission {prev_ref}. Reason: {form.review_remarks}",
            category="REMINDER",
            sender_user_id=principal.user_id,
            link_path=f"/user/forms/{form.id}",
            commit=False,
        )

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=form.admin_id,
        action="FEEDBACK_REJECTED",
        entity_type="FeedbackForm",
        entity_id=form.id,
        ip_address=ip_address,
        metadata_json={
            "previous_submission_reference": prev_ref,
            "equipment_identifier": eq_label,
            "remarks": form.review_remarks,
        },
    )
    db.commit()
    return {
        "feedback_form_id": form.id,
        "status": form.status,
        "approval_status": "REJECTED",
        "message": "Submission rejected and returned to the user for revision.",
    }
