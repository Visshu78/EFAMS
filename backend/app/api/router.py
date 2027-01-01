from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db, is_sqlite
from app.core.deps import (
    PrincipalContext,
    check_auth_rate_limit,
    get_current_principal,
    require_roles,
)
from app.models.entities import User, UserRole, UserSession
from app.schemas.api_schemas import (
    AuthTokensOut,
    BulkAssignEquipmentRequest,
    ChangePasswordRequest,
    CreateAccountRequest,
    CreateCategoryRequest,
    CreateDistributionRequest,
    CreateTemplateRequest,
    FinalSubmitRequest,
    ForgotPasswordRequestCreate,
    GenerateAISummaryRequest,
    LoginRequest,
    ProfileUpdateRequest,
    PublishTemplateRequest,
    RefreshTokenRequest,
    ResetCredentialRequest,
    ResolvePasswordResetRequest,
    ReviewSubmissionRequest,
    SaveDraftRequest,
    SendNotificationRequest,
    SessionOut,
    UpdateAccountRequest,
    UpdateCategoryRequest,
    UpdateDistributionStatusRequest,
    UpdateEquipmentItemMetaRequest,
    UpdateTemplateRequest,
)
from app.services import (
    activity_service,
    analytics_service,
    auth_service,
    captcha_service,
    distribution_service,
    equipment_service,
    form_builder_service,
    submission_service,
    user_service,
)

settings = get_settings()
api_router = APIRouter(prefix="/api/v1")


# =========================================================
# 1. AUTHENTICATION & PROFILE
# =========================================================

@api_router.get("/auth/captcha", tags=["Authentication"])
def get_login_captcha():
    return captcha_service.generate_captcha()


@api_router.post("/auth/login", response_model=AuthTokensOut, tags=["Authentication"])
def login(
    payload: LoginRequest,
    request: Request,
    _: None = Depends(check_auth_rate_limit),
    db: Session = Depends(get_db),
):
    captcha_service.verify_and_consume_captcha(
        captcha_id=payload.captcha_id,
        captcha_answer=payload.captcha_answer,
    )
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return auth_service.authenticate_user(
        db,
        username=payload.username,
        password=payload.password,
        ip_address=ip,
        user_agent=ua,
    )


@api_router.post("/auth/refresh", response_model=AuthTokensOut, tags=["Authentication"])
def refresh_tokens(
    payload: RefreshTokenRequest,
    request: Request,
    _: None = Depends(check_auth_rate_limit),
    db: Session = Depends(get_db),
):
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    return auth_service.rotate_refresh_session(
        db,
        raw_refresh_token=payload.refresh_token,
        ip_address=ip,
        user_agent=ua,
    )


@api_router.post("/auth/logout", tags=["Authentication"])
def logout(
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    auth_service.revoke_session(db, principal)
    return {"detail": "Logged out successfully."}


@api_router.get("/auth/me", tags=["Authentication"])
def get_me(
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    user = db.get(User, principal.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return auth_service.serialize_user_summary(db, user)


@api_router.put("/auth/profile", tags=["Authentication"])
def update_own_profile(
    payload: ProfileUpdateRequest,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    user = db.get(User, principal.user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    if payload.email:
        user_service._ensure_unique_username_email(db, None, payload.email, exclude_user_id=user.id)
        user.email = payload.email.strip().lower()
    else:
        user.email = None
    user.full_name = payload.full_name.strip()
    user.contact_info = payload.contact_info
    user.unit_designation = payload.unit_designation
    db.commit()
    db.refresh(user)
    return auth_service.serialize_user_summary(db, user)


@api_router.post("/auth/change-password", tags=["Authentication"])
def change_password(
    payload: ChangePasswordRequest,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    auth_service.change_own_password(
        db,
        principal,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return {"detail": "Password updated and other sessions revoked."}


@api_router.post("/auth/forgot-password", tags=["Authentication"])
def forgot_password_request(
    payload: ForgotPasswordRequestCreate,
    request: Request,
    _: None = Depends(check_auth_rate_limit),
    db: Session = Depends(get_db),
):
    ip = request.client.host if request.client else None
    return user_service.submit_password_reset_request(
        db,
        username=payload.username,
        reason=payload.reason,
        ip_address=ip,
    )


@api_router.get("/password-reset-requests", tags=["Authentication"])
def list_password_reset_requests(
    status_filter: Optional[str] = Query(default="PENDING"),
    target_role: Optional[str] = Query(default=None),
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    items = user_service.list_password_reset_requests(
        db,
        principal,
        status_filter=status_filter,
        target_role=target_role,
    )
    return {"items": items, "total": len(items)}


@api_router.post("/password-reset-requests/{request_id}/resolve", tags=["Authentication"])
def resolve_password_reset_request(
    request_id: str,
    payload: ResolvePasswordResetRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return user_service.resolve_password_reset_request(
        db,
        principal,
        request_id=request_id,
        action=payload.action,
        temporary_password=payload.temporary_password,
        resolution_notes=payload.resolution_notes,
    )


@api_router.get("/auth/sessions", response_model=list[SessionOut], tags=["Authentication"])
def list_active_sessions(
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    sessions = db.scalars(
        select(UserSession)
        .where(UserSession.user_id == principal.user_id, UserSession.revoked_at.is_(None))
        .order_by(UserSession.created_at.desc())
    ).all()
    return [
        SessionOut(
            id=s.id,
            ip_address=s.ip_address,
            user_agent=s.user_agent,
            created_at=s.created_at,
            expires_at=s.expires_at,
            is_current=(s.id == principal.session_id),
        )
        for s in sessions
    ]


@api_router.delete("/auth/sessions/{session_id}", tags=["Authentication"])
def revoke_specific_session(
    session_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    auth_service.revoke_session(db, principal, session_id=session_id)
    return {"detail": "Session revoked."}


# =========================================================
# 2. SUPER ADMIN -> ADMIN MANAGEMENT
# =========================================================

@api_router.get("/admins", tags=["Admin Management"])
def list_admins(
    search: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return {"items": user_service.list_admins_with_stats(db, search=search)}


@api_router.post("/admins", status_code=status.HTTP_201_CREATED, tags=["Admin Management"])
def create_admin(
    payload: CreateAccountRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    adm = user_service.create_admin_account(db, principal, payload)
    return auth_service.serialize_user_summary(db, adm)


@api_router.patch("/admins/{admin_id}", tags=["Admin Management"])
def update_admin(
    admin_id: str,
    payload: UpdateAccountRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    adm = user_service.update_admin_account(db, principal, admin_id, payload)
    return auth_service.serialize_user_summary(db, adm)


@api_router.post("/admins/{admin_id}/reset-credentials", tags=["Admin Management"])
def reset_admin_credentials(
    admin_id: str,
    payload: ResetCredentialRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    user_service.reset_admin_password(db, principal, admin_id, payload.new_password)
    return {"detail": "Admin credentials reset and active sessions invalidated."}


# =========================================================
# 3. ADMIN (AND SUPER ADMIN VIEW) -> USER MANAGEMENT
# =========================================================

@api_router.get("/users", tags=["User Management"])
def list_users(
    admin_id: Optional[str] = None,
    search: Optional[str] = None,
    include_self: bool = False,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        "items": user_service.list_users_with_stats(
            db, principal, admin_filter_id=admin_id, search=search, include_self=include_self
        )
    }


@api_router.post("/users", status_code=status.HTTP_201_CREATED, tags=["User Management"])
def create_user(
    payload: CreateAccountRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    u = user_service.create_user_account(db, principal, payload)
    return auth_service.serialize_user_summary(db, u)


@api_router.get("/users/{user_id}", tags=["User Management"])
def get_user_detail(
    user_id: str,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.USER)),
    db: Session = Depends(get_db),
):
    return user_service.get_user_detail_with_assignments(db, principal, user_id)


@api_router.patch("/users/{user_id}", tags=["User Management"])
def update_user(
    user_id: str,
    payload: UpdateAccountRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    u = user_service.update_user_account(db, principal, user_id, payload)
    return auth_service.serialize_user_summary(db, u)


@api_router.post("/users/{user_id}/reset-credentials", tags=["User Management"])
def reset_user_credentials(
    user_id: str,
    payload: ResetCredentialRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    user_service.reset_user_password(db, principal, user_id, payload.new_password)
    return {"detail": "User credentials reset successfully."}


# =========================================================
# 4. DYNAMIC FORM BUILDER & TEMPLATE VERSIONING
# =========================================================

@api_router.get("/form-templates/default-schema", tags=["Form Builder"])
def get_default_form_schema(
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
):
    return form_builder_service.build_default_seven_section_schema()


@api_router.get("/form-templates", tags=["Form Builder"])
def list_form_templates(
    active_only: bool = False,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return {"items": form_builder_service.list_templates(db, principal, active_only=active_only)}


@api_router.post("/form-templates", status_code=status.HTTP_201_CREATED, tags=["Form Builder"])
def create_form_template(
    payload: CreateTemplateRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    tmpl = form_builder_service.create_template(db, principal, payload)
    return form_builder_service.get_template_detail(db, principal, tmpl.id)


@api_router.get("/form-templates/{template_id}", tags=["Form Builder"])
def get_form_template(
    template_id: str,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return form_builder_service.get_template_detail(db, principal, template_id)


@api_router.patch("/form-templates/{template_id}", tags=["Form Builder"])
def update_form_template(
    template_id: str,
    payload: UpdateTemplateRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    tmpl = form_builder_service.update_template(db, principal, template_id, payload)
    return form_builder_service.get_template_detail(db, principal, tmpl.id)


@api_router.post("/form-templates/{template_id}/publish", tags=["Form Builder"])
def publish_form_template(
    template_id: str,
    payload: PublishTemplateRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    ver = form_builder_service.publish_template_version(
        db, principal, template_id, change_notes=payload.change_notes
    )
    return {
        "version_id": ver.id,
        "template_id": ver.template_id,
        "version_number": ver.version_number,
        "published_at": ver.published_at,
    }


@api_router.delete("/form-templates/{template_id}", tags=["Form Builder"])
def delete_form_template(
    template_id: str,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return form_builder_service.delete_template(db, principal, template_id)


@api_router.get("/form-template-versions/{version_id}", tags=["Form Builder"])
def get_template_version(
    version_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    return form_builder_service.get_template_version_snapshot(db, version_id)


@api_router.get("/form-templates/{template_id}/printable-pdf", tags=["Form Builder"])
def download_template_printable_pdf(
    template_id: str,
    version_id: Optional[str] = None,
    use_draft: bool = False,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    from app.services.printable_form_service import build_form_pages_and_zones, export_pages_to_pdf_bytes

    if version_id:
        snap = form_builder_service.get_template_version_snapshot(db, version_id)
        schema_json = snap["schema_json"]
        tmpl_name = snap["template_name"]
        ver_label = str(snap["version_number"])
        fname_slug = f"v{ver_label}"
    else:
        detail = form_builder_service.get_template_detail(db, principal, template_id)
        tmpl_name = detail["name"]
        if use_draft and principal.is_super_admin:
            schema_json = detail["draft_schema_json"]
            ver_label = f"{detail.get('current_version_number') or 'Draft'}"
            fname_slug = f"{detail['code']}_draft"
        elif detail.get("current_published_schema_json"):
            schema_json = detail["current_published_schema_json"]
            ver_label = str(detail["current_version_number"])
            fname_slug = f"{detail['code']}_v{ver_label}"
        else:
            schema_json = detail["draft_schema_json"]
            ver_label = "Draft"
            fname_slug = f"{detail['code']}_draft"

    meta = {
        "form_title": tmpl_name,
        "form_reference": tmpl_name[:28],
        "equipment_name": tmpl_name,
        "equipment_identifier": "",
        "version_number": ver_label,
    }
    pages, _ = build_form_pages_and_zones(schema_json, meta)
    pdf_bytes = export_pages_to_pdf_bytes(pages)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname_slug}_printable_form.pdf"'},
    )


# =========================================================
# 5. EQUIPMENT CLASSIFICATION
# =========================================================

@api_router.get("/categories", tags=["Equipment Classification"])
def list_categories(
    admin_id: Optional[str] = None,
    active_only: bool = False,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        "items": equipment_service.list_categories(
            db, principal, admin_filter_id=admin_id, active_only=active_only
        )
    }


@api_router.post("/categories", status_code=status.HTTP_201_CREATED, tags=["Equipment Classification"])
def create_category(
    payload: CreateCategoryRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    cat = equipment_service.create_category(db, principal, payload)
    return {"id": cat.id, "name": cat.name, "description": cat.description, "is_active": cat.is_active}


@api_router.patch("/categories/{category_id}", tags=["Equipment Classification"])
def update_category(
    category_id: str,
    payload: UpdateCategoryRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    cat = equipment_service.update_category(db, principal, category_id, payload)
    return {"id": cat.id, "name": cat.name, "description": cat.description, "is_active": cat.is_active}


# =========================================================
# 6. DISTRIBUTIONS & EQUIPMENT INVENTORY
# =========================================================

@api_router.get("/distributions", tags=["Distributions"])
def list_distributions(
    admin_id: Optional[str] = None,
    category_id: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        "items": distribution_service.list_distributions(
            db,
            principal,
            admin_filter_id=admin_id,
            category_id=category_id,
            status_filter=status_filter,
            search=search,
        )
    }


@api_router.post("/distributions", status_code=status.HTTP_201_CREATED, tags=["Distributions"])
def create_distribution(
    payload: CreateDistributionRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.create_distribution(db, principal, payload)


@api_router.get("/distributions/{distribution_id}", tags=["Distributions"])
def get_distribution_detail(
    distribution_id: str,
    item_status: Optional[str] = None,
    assigned_user_id: Optional[str] = None,
    search_item: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.get_distribution_detail(
        db,
        principal,
        distribution_id,
        item_status_filter=item_status,
        assigned_user_filter=assigned_user_id,
        search_item=search_item,
    )


@api_router.post("/distributions/{distribution_id}/bulk-assign", tags=["Distributions"])
def bulk_assign_items(
    distribution_id: str,
    payload: BulkAssignEquipmentRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.bulk_assign_equipment_items(db, principal, distribution_id, payload)


@api_router.patch("/distributions/{distribution_id}/status", tags=["Distributions"])
def change_distribution_status(
    distribution_id: str,
    payload: UpdateDistributionStatusRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.update_distribution_status(db, principal, distribution_id, payload.status)


@api_router.get("/equipment-items", tags=["Equipment Management"])
def list_equipment_inventory(
    admin_id: Optional[str] = None,
    category_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = None,
    limit: int = 200,
    offset: int = 0,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.list_equipment_inventory(
        db,
        principal,
        admin_filter_id=admin_id,
        category_id=category_id,
        distribution_id=distribution_id,
        status_filter=status_filter,
        search=search,
        limit=limit,
        offset=offset,
    )


@api_router.patch("/equipment-items/{equipment_item_id}", tags=["Equipment Management"])
def update_equipment_item(
    equipment_item_id: str,
    payload: UpdateEquipmentItemMetaRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return distribution_service.update_equipment_item_meta(db, principal, equipment_item_id, payload)


# =========================================================
# 7. USER FEEDBACK FILLING & SUBMISSION MODULE
# =========================================================

@api_router.get("/my-forms", tags=["User Feedback"])
def get_my_assigned_forms(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = None,
    sort_order: str = "desc",
    principal: PrincipalContext = Depends(require_roles(UserRole.USER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return {
        "items": submission_service.list_user_assigned_forms(
            db, principal, status_filter=status_filter, search=search, sort_order=sort_order
        )
    }


@api_router.get("/feedback-forms/{feedback_form_id}", tags=["User Feedback"])
def get_feedback_form(
    feedback_form_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    return submission_service.get_feedback_form_for_filling(db, principal, feedback_form_id)


@api_router.put("/feedback-forms/{feedback_form_id}/draft", tags=["User Feedback"])
def save_form_draft(
    feedback_form_id: str,
    payload: SaveDraftRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.USER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return submission_service.save_feedback_draft(db, principal, feedback_form_id, payload.response_json)


@api_router.post("/feedback-forms/{feedback_form_id}/submit", status_code=status.HTTP_201_CREATED, tags=["User Feedback"])
def submit_feedback_form(
    feedback_form_id: str,
    payload: FinalSubmitRequest,
    request: Request,
    principal: PrincipalContext = Depends(require_roles(UserRole.USER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    ip = request.client.host if request.client else None
    return submission_service.submit_final_feedback(
        db,
        principal,
        feedback_form_id,
        response_json=payload.response_json,
        confirm_final_lock=payload.confirm_final_lock,
        ip_address=ip,
        source_mode=payload.source_mode,
    )


@api_router.post("/feedback-forms/{feedback_form_id}/pull-back", tags=["User Feedback"])
def pull_back_feedback(
    feedback_form_id: str,
    request: Request,
    principal: PrincipalContext = Depends(require_roles(UserRole.USER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return submission_service.pull_back_submitted_feedback(
        db,
        principal,
        feedback_form_id,
        ip_address=request.client.host if request.client else None,
    )


@api_router.post("/submissions/{submission_or_form_id}/review", tags=["Feedback Management"])
def review_submission(
    submission_or_form_id: str,
    payload: ReviewSubmissionRequest,
    request: Request,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return submission_service.review_submitted_feedback(
        db,
        principal,
        submission_or_form_id,
        decision=payload.decision,
        remarks=payload.remarks,
        ip_address=request.client.host if request.client else None,
    )


@api_router.get("/feedback-forms/{feedback_form_id}/printable-pdf", tags=["Handwritten OCR & AI"])
def download_printable_feedback_form_pdf(
    feedback_form_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services.printable_form_service import build_form_pages_and_zones, export_pages_to_pdf_bytes

    ctx = submission_service.get_feedback_form_for_filling(db, principal, feedback_form_id)
    meta = {
        "form_reference": ctx["form_reference"],
        "equipment_name": ctx["equipment"]["equipment_name"],
        "equipment_identifier": ctx["equipment"]["equipment_identifier"],
        "version_number": str(ctx["template_version"]["version_number"]),
    }
    pages, _ = build_form_pages_and_zones(ctx["template_version"]["schema_json"], meta)
    pdf_bytes = export_pages_to_pdf_bytes(pages)
    fname = f"{ctx['equipment']['equipment_identifier']}_blank_form.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@api_router.get("/feedback-forms/{feedback_form_id}/sample-handwritten-scan", tags=["Handwritten OCR & AI"])
def download_sample_handwritten_scan_pdf(
    feedback_form_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services.printable_form_service import generate_synthetic_handwritten_scan

    ctx = submission_service.get_feedback_form_for_filling(db, principal, feedback_form_id)
    meta = {
        "form_reference": ctx["form_reference"],
        "equipment_name": ctx["equipment"]["equipment_name"],
        "equipment_identifier": ctx["equipment"]["equipment_identifier"],
        "version_number": str(ctx["template_version"]["version_number"]),
    }
    schema_json = ctx["template_version"]["schema_json"]
    # Build realistic handwritten values matching whatever dynamic sections exist on this template
    sample_sections: dict = {}
    for sec in schema_json.get("sections", []):
        sid = sec["id"]
        if sec["kind"] == "FIELD_GROUP":
            f_obj = {}
            for fld in sec.get("fields", []):
                if fld["field_type"] == "month_year":
                    f_obj[fld["id"]] = "2026-09"
                elif fld["field_type"] == "date":
                    f_obj[fld["id"]] = "2026-09-15"
                elif fld["field_type"] == "number":
                    f_obj[fld["id"]] = "8"
                elif fld["field_type"] in ("dropdown", "radio", "binary") and fld.get("options"):
                    f_obj[fld["id"]] = fld["options"][1] if len(fld["options"]) > 1 else fld["options"][0]
                else:
                    f_obj[fld["id"]] = "Field Trial Sector B"
            sample_sections[sid] = f_obj
        elif sec["kind"] == "LONG_TEXT":
            title_low = sec["title"].lower()
            if "disadvantage" in title_low:
                txt = "Battery latch stiff in sub-zero conditions and spare cable boot wears early."
            elif "advantage" in title_low:
                txt = "Clear encrypted signal at 20 km range and 35 percent lighter carry load."
            else:
                txt = "Unit fully serviceable across 280 field hours with zero unplanned downtime."
            sample_sections[sid] = {"text": txt}
        elif sec["kind"] == "DYNAMIC_TABLE":
            c_obj: dict = {}
            for r_i, row in enumerate(sec.get("rows", []), start=1):
                c_obj[row["id"]] = {}
                for c_i, col in enumerate(sec.get("columns", []), start=1):
                    if col["input_type"] == "dropdown" and col.get("options"):
                        c_obj[row["id"]][col["id"]] = col["options"][0]
                    elif col["input_type"] == "number":
                        c_obj[row["id"]][col["id"]] = str(10 + r_i * 2)
                    elif c_i == 1:
                        c_obj[row["id"]][col["id"]] = f"Baseline {r_i}"
                    elif c_i == 2:
                        c_obj[row["id"]][col["id"]] = f"Improved {r_i}"
                    else:
                        c_obj[row["id"]][col["id"]] = "Meets CCOR"
            sample_sections[sid] = {"cells": c_obj}
        elif sec["kind"] == "RATING_MATRIX":
            r_obj = {}
            for p_i, param in enumerate(sec.get("parameters", [])):
                r_obj[param["id"]] = 5 if p_i % 2 == 0 else 4
            sample_sections[sid] = {"ratings": r_obj}

    pdf_bytes = generate_synthetic_handwritten_scan(schema_json, meta, {"sections": sample_sections})
    fname = f"{ctx['equipment']['equipment_identifier']}_filled_handwritten_scan.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@api_router.post("/feedback-forms/{feedback_form_id}/ocr-extract", tags=["Handwritten OCR & AI"])
async def extract_uploaded_handwritten_scan(
    feedback_form_id: str,
    file: UploadFile = File(...),
    principal: PrincipalContext = Depends(require_roles(UserRole.USER, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    from starlette.concurrency import run_in_threadpool
    from app.services.ai_engine_service import extract_handwritten_scan_to_sections
    from app.services.printable_form_service import validate_and_sanitize_ocr_upload

    ctx = submission_service.get_feedback_form_for_filling(db, principal, feedback_form_id)
    if ctx["is_locked"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This feedback form is already finalized and locked.",
        )

    raw_bytes = await file.read()
    sanitized_bytes, safe_ext = validate_and_sanitize_ocr_upload(raw_bytes, file.filename or "scan.pdf")

    meta = {
        "form_reference": ctx["form_reference"],
        "equipment_name": ctx["equipment"]["equipment_name"],
        "equipment_identifier": ctx["equipment"]["equipment_identifier"],
        "version_number": str(ctx["template_version"]["version_number"]),
    }

    import logging

    try:
        result = await run_in_threadpool(
            extract_handwritten_scan_to_sections,
            schema_json=ctx["template_version"]["schema_json"],
            meta=meta,
            file_bytes=sanitized_bytes,
            filename=f"sanitized_scan{safe_ext}",
        )
    except HTTPException:
        raise
    except Exception:
        logging.getLogger(__name__).exception("Handwritten OCR extraction failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Offline OCR engine is temporarily unavailable. Please try again.",
        )

    # Automatically persist extracted answers into draft_response_json for step-by-step user review
    submission_service.save_feedback_draft(
        db,
        principal,
        feedback_form_id,
        {"sections": result["sections"]},
    )
    return result


# =========================================================
# 8. FEEDBACK SUBMISSIONS MANAGEMENT, ANALYTICS & EXPORTS
# =========================================================

@api_router.get("/submissions", tags=["Feedback Management"])
def list_submissions(
    admin_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    category_id: Optional[str] = None,
    user_id: Optional[str] = None,
    template_id: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    search: Optional[str] = None,
    limit: int = 200,
    offset: int = 0,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return submission_service.list_feedback_records(
        db,
        principal,
        admin_filter_id=admin_id,
        distribution_id=distribution_id,
        category_id=category_id,
        user_id=user_id,
        template_id=template_id,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        search=search,
        limit=limit,
        offset=offset,
    )


@api_router.get("/submissions/export", tags=["Feedback Management"])
def export_submissions_report(
    format: str = Query(default="csv", pattern=r"^(csv|xlsx)$"),
    admin_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    category_id: Optional[str] = None,
    user_id: Optional[str] = None,
    template_id: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    search: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    file_bytes, media_type, filename = analytics_service.export_feedback_records(
        db,
        principal,
        export_format=format,
        admin_filter_id=admin_id,
        distribution_id=distribution_id,
        category_id=category_id,
        user_id=user_id,
        template_id=template_id,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        search=search,
    )
    return Response(
        content=file_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@api_router.get("/submissions/{submission_or_form_id}", tags=["Feedback Management"])
def get_submission_record(
    submission_or_form_id: str,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return submission_service.get_submission_detail(db, principal, submission_or_form_id)


@api_router.get("/submissions/{submission_or_form_id}/pdf", tags=["Feedback Management"])
def view_submission_pdf(
    submission_or_form_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services.submission_pdf_service import generate_submission_pdf

    if principal.role == UserRole.USER:
        detail = submission_service.get_feedback_form_for_filling(db, principal, submission_or_form_id)
    else:
        try:
            detail = submission_service.get_submission_detail(db, principal, submission_or_form_id)
        except HTTPException:
            detail = submission_service.get_feedback_form_for_filling(db, principal, submission_or_form_id)

    pdf_bytes = generate_submission_pdf(detail)
    ref = (
        (detail.get("submission") or {}).get("submission_reference")
        or (detail.get("equipment") or {}).get("equipment_identifier")
        or "submission"
    )
    safe_ref = "".join(ch if ch.isalnum() or ch in "-_" else "_" for ch in str(ref))
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="PARAKH_{safe_ref}.pdf"'},
    )


@api_router.get("/dashboard/super-admin", tags=["Dashboards & Analytics"])
def super_admin_dashboard(
    user_id: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    return analytics_service.get_super_admin_dashboard(db, user_id=user_id or None)


@api_router.get("/dashboard/admin", tags=["Dashboards & Analytics"])
def admin_dashboard(
    user_id: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return analytics_service.get_admin_dashboard(db, principal, user_id=user_id or None)


@api_router.get("/dashboard/user", tags=["Dashboards & Analytics"])
def user_dashboard(
    principal: PrincipalContext = Depends(require_roles(UserRole.USER)),
    db: Session = Depends(get_db),
):
    return analytics_service.get_user_dashboard(db, principal)


@api_router.get("/analytics/ai-summary/latest", tags=["Handwritten OCR & AI"])
def get_latest_saved_ai_summary(
    distribution_id: Optional[str] = None,
    category_id: Optional[str] = None,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    from app.services.ai_engine_service import get_latest_ai_summary

    return get_latest_ai_summary(
        db,
        principal,
        distribution_id=distribution_id or None,
        category_id=category_id or None,
    )


@api_router.get("/analytics/ai-summary/reports", tags=["Handwritten OCR & AI"])
def list_saved_ai_reports(
    limit: int = 50,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    from app.services.ai_engine_service import list_ai_summaries

    return {"items": list_ai_summaries(db, principal, limit=limit)}


@api_router.get("/analytics/ai-summary/reports/{summary_id}", tags=["Handwritten OCR & AI"])
def get_saved_ai_report(
    summary_id: str,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    from app.services.ai_engine_service import get_ai_summary_by_id

    return get_ai_summary_by_id(db, principal, summary_id)


@api_router.post("/analytics/ai-summary", tags=["Handwritten OCR & AI"])
def generate_ai_summary(
    payload: GenerateAISummaryRequest,
    principal: PrincipalContext = Depends(require_roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    import logging
    from app.services.ai_engine_service import generate_ai_feedback_summary

    try:
        return generate_ai_feedback_summary(
            db,
            principal,
            distribution_id=payload.distribution_id or None,
            category_id=payload.category_id or None,
            equipment_name=payload.equipment_name or None,
            user_id=payload.user_id or None,
            date_from=payload.date_from,
            date_to=payload.date_to,
        )
    except HTTPException:
        raise
    except Exception:
        logging.getLogger(__name__).exception("AI summary generation failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Offline AI analysis engine is temporarily unavailable. Please try again.",
        )


# =========================================================
# 9. ACTIVITY LOGS & SYSTEM POSTURE
# =========================================================

@api_router.get("/activity-logs", tags=["System Management"])
def get_activity_logs(
    action: Optional[str] = None,
    entity_type: Optional[str] = None,
    actor_id: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.ADMIN)),
    db: Session = Depends(get_db),
):
    return activity_service.list_activity_logs(
        db,
        principal,
        action=action,
        entity_type=entity_type,
        actor_id=actor_id,
        limit=limit,
        offset=offset,
    )


@api_router.get("/system/database/tables", tags=["System Management"])
def list_database_tables(
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    from sqlalchemy import inspect as sa_inspect, text

    inspector = sa_inspect(db.get_bind())
    table_names = sorted(t for t in inspector.get_table_names() if not t.startswith("sqlite_"))
    items = []
    for tname in table_names:
        cnt = db.execute(text(f'SELECT COUNT(*) FROM "{tname}"')).scalar() or 0
        cols = [c["name"] for c in inspector.get_columns(tname)]
        items.append({"name": tname, "row_count": int(cnt), "columns": cols})
    return {"items": items}


@api_router.get("/system/database/tables/{table_name}", tags=["System Management"])
def preview_database_table(
    table_name: str,
    limit: int = 100,
    principal: PrincipalContext = Depends(require_roles(UserRole.SUPER_ADMIN)),
    db: Session = Depends(get_db),
):
    from sqlalchemy import inspect as sa_inspect, text

    inspector = sa_inspect(db.get_bind())
    valid_tables = {t for t in inspector.get_table_names() if not t.startswith("sqlite_")}
    if table_name not in valid_tables:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Table not found.")

    safe_limit = max(1, min(limit, 200))
    total_rows = db.execute(text(f'SELECT COUNT(*) FROM "{table_name}"')).scalar() or 0
    result = db.execute(text(f'SELECT * FROM "{table_name}" LIMIT :lim'), {"lim": safe_limit})
    columns = list(result.keys())
    masked_cols = {"password_hash", "token_hash", "refresh_token_hash"}

    rows = []
    for row in result.mappings().all():
        clean_row = {}
        for col in columns:
            val = row[col]
            if col in masked_cols:
                clean_row[col] = "••••••••" if val else None
            elif isinstance(val, (dict, list)):
                clean_row[col] = val
            elif val is None:
                clean_row[col] = None
            else:
                clean_row[col] = str(val)
        rows.append(clean_row)

    return {
        "table": table_name,
        "total_rows": int(total_rows),
        "columns": columns,
        "rows": rows,
    }


# =========================================================
# 10. IN-APP NOTIFICATIONS & REMINDERS
# =========================================================

@api_router.get("/notifications", tags=["Notifications"])
def get_my_notifications(
    limit: int = 40,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services import notification_service

    return notification_service.list_notifications(db, principal, limit=limit)


@api_router.get("/notifications/targets", tags=["Notifications"])
def get_notification_targets(
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services import notification_service

    return notification_service.list_notifiable_targets(db, principal)


@api_router.post("/notifications/send", status_code=status.HTTP_201_CREATED, tags=["Notifications"])
def send_notification_or_reminder(
    payload: SendNotificationRequest,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services import notification_service

    return notification_service.send_manual_notification(db, principal, payload)


@api_router.post("/notifications/{notification_id}/read", tags=["Notifications"])
def mark_one_notification_read(
    notification_id: str,
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services import notification_service

    return notification_service.mark_notification_read(db, principal, notification_id)


@api_router.post("/notifications/read-all", tags=["Notifications"])
def mark_all_my_notifications_read(
    principal: PrincipalContext = Depends(get_current_principal),
    db: Session = Depends(get_db),
):
    from app.services import notification_service

    return notification_service.mark_all_notifications_read(db, principal)
