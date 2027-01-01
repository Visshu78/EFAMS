import copy
import re
from typing import Any, Dict, Optional
from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import Distribution, FormTemplate, FormTemplateVersion, TemplateStatus
from app.schemas.api_schemas import CreateTemplateRequest, FormSchemaDocument, UpdateTemplateRequest
from app.services.activity_service import log_activity


def build_default_seven_section_schema() -> Dict[str, Any]:
    """
    Generates the standard 7-section configurable FD FMN Equipment Assessment Form schema
    specified in PRD Section 5.2. Every section, field, table row/col, and rating point
    is stored in database JSON and fully editable by Super Admin.
    """
    return {
        "schema_format_version": "1.0",
        "sections": [
            {
                "id": "basic_details",
                "section_number": 1,
                "kind": "FIELD_GROUP",
                "is_core": True,
                "title": "Basic Details",
                "description": "Operational receipt, quantity exploited, and field formation terrain/climate parameters.",
                "required": True,
                "placeholder": "",
                "max_length": 4000,
                "fields": [
                    {
                        "id": "receipt_month_year",
                        "label": "Months and year of receipt at FD FMN",
                        "field_type": "month_year",
                        "required": True,
                        "placeholder": "YYYY-MM",
                        "help_text": "Specify month and year of induction at Field Formation.",
                        "options": [],
                    },
                    {
                        "id": "eqpt_qty_exploited",
                        "label": "No. (QTY) of Eqpt Expl",
                        "field_type": "number",
                        "required": True,
                        "placeholder": "Enter quantity exploited",
                        "help_text": "Number of equipment units operationally exploited.",
                        "options": [],
                    },
                    {
                        "id": "terrain_climate_conditions",
                        "label": "Trn and climate conditions of Expl",
                        "field_type": "dropdown",
                        "required": True,
                        "placeholder": "Select terrain & climate condition",
                        "help_text": "Predominant terrain and climatic conditions during exploitation.",
                        "options": [
                            "Plains / Semi-Arid",
                            "High Altitude / Extreme Cold",
                            "Mountainous / Temperate",
                            "Desert / Extreme Heat",
                            "Jungle / Humid Riverine",
                            "Mixed Operational Sector",
                        ],
                    },
                ],
                "row_header_label": "Parameter",
                "rows": [],
                "columns": [],
                "parameters": [],
            },
            {
                "id": "present_serviceability",
                "section_number": 2,
                "kind": "LONG_TEXT",
                "is_core": True,
                "title": "Present Serviceability State",
                "description": "Report current operational readiness, defects noticed, downtime, and spares state.",
                "required": True,
                "placeholder": "Enter detailed present serviceability state of this equipment unit...",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Parameter",
                "rows": [],
                "columns": [],
                "parameters": [],
            },
            {
                "id": "ccor_comparison_matrix",
                "section_number": 3,
                "kind": "DYNAMIC_TABLE",
                "is_core": True,
                "title": "Comparison Matrix w.r.t. CCOR",
                "description": "Comparative assessment of inducted equipment against existing inventory and CCOR benchmarks.",
                "required": True,
                "placeholder": "",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Comparison Parameter",
                "rows": [
                    {"id": "ccor_range_accuracy", "label": "Effective Range & Accuracy", "required": True},
                    {"id": "ccor_mobility_weight", "label": "Portability, Weight & Ergonomics", "required": True},
                    {"id": "ccor_power_endurance", "label": "Power / Battery Endurance", "required": True},
                    {"id": "ccor_ruggedness", "label": "All-Weather Ruggedness & Night Capability", "required": True},
                ],
                "columns": [
                    {
                        "id": "col_existing_eqpt",
                        "header": "Existing Equipment",
                        "input_type": "short_text",
                        "required": True,
                        "placeholder": "Baseline value",
                        "options": [],
                    },
                    {
                        "id": "col_new_eqpt",
                        "header": "New Equipment",
                        "input_type": "short_text",
                        "required": True,
                        "placeholder": "Observed performance",
                        "options": [],
                    },
                    {
                        "id": "col_remarks",
                        "header": "Remarks",
                        "input_type": "short_text",
                        "required": False,
                        "placeholder": "Operational remarks",
                        "options": [],
                    },
                ],
                "parameters": [],
            },
            {
                "id": "major_advantages",
                "section_number": 4,
                "kind": "LONG_TEXT",
                "is_core": True,
                "title": "Major Advantages",
                "description": "Key tactical, technical, and logistical advantages observed during field trials/exploitation.",
                "required": True,
                "placeholder": "Describe major operational advantages observed...",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Parameter",
                "rows": [],
                "columns": [],
                "parameters": [],
            },
            {
                "id": "major_disadvantages",
                "section_number": 5,
                "kind": "LONG_TEXT",
                "is_core": True,
                "title": "Major Disadvantages",
                "description": "Limitations, vulnerabilities, maintenance bottlenecks, or ergonomic shortcomings observed.",
                "required": True,
                "placeholder": "Describe major disadvantages or limitations observed...",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Parameter",
                "rows": [],
                "columns": [],
                "parameters": [],
            },
            {
                "id": "improvement_recommendations",
                "section_number": 6,
                "kind": "DYNAMIC_TABLE",
                "is_core": True,
                "title": "Recommendations for Improvement in Equipment",
                "description": "Structured engineering, ergonomic, and doctrinal improvement recommendations.",
                "required": True,
                "placeholder": "",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Subsystem / Area",
                "rows": [
                    {"id": "imp_hardware", "label": "Hardware / Mechanical Design", "required": True},
                    {"id": "imp_interface", "label": "Controls, Optics / User Interface", "required": True},
                    {"id": "imp_sustainment", "label": "Spares, Tools & Field Maintenance", "required": False},
                ],
                "columns": [
                    {
                        "id": "col_deficiency",
                        "header": "Observed Deficiency",
                        "input_type": "short_text",
                        "required": True,
                        "placeholder": "Issue noticed",
                        "options": [],
                    },
                    {
                        "id": "col_proposed_mod",
                        "header": "Recommended Modification",
                        "input_type": "long_text",
                        "required": True,
                        "placeholder": "Suggested improvement",
                        "options": [],
                    },
                    {
                        "id": "col_priority",
                        "header": "Priority",
                        "input_type": "dropdown",
                        "required": True,
                        "placeholder": "Select priority",
                        "options": ["Critical", "High", "Moderate", "Low"],
                    },
                ],
                "parameters": [],
            },
            {
                "id": "co_cso_recommendations",
                "section_number": 7,
                "kind": "RATING_MATRIX",
                "is_core": True,
                "title": "Recommendations of CO/CSO",
                "description": "Quantitative evaluation on a 1 (Lowest) to 5 (Highest) scale across core operational parameters.",
                "required": True,
                "placeholder": "",
                "max_length": 4000,
                "fields": [],
                "row_header_label": "Evaluation Parameter",
                "rows": [],
                "columns": [],
                "parameters": [
                    {
                        "id": "eval_op_effectiveness",
                        "label": "Operational Effectiveness",
                        "description": "Suitability for assigned tactical role.",
                        "required": True,
                    },
                    {
                        "id": "eval_reliability",
                        "label": "Reliability",
                        "description": "Consistency of performance without field failure.",
                        "required": True,
                    },
                    {
                        "id": "eval_ease_maintenance",
                        "label": "Ease of Maintenance",
                        "description": "Unit-level repairability and diagnostic ease.",
                        "required": True,
                    },
                    {
                        "id": "eval_overall_perf",
                        "label": "Overall Performance",
                        "description": "Overall CO/CSO suitability rating.",
                        "required": True,
                    },
                ],
            },
        ],
    }


def validate_and_normalize_schema(schema_doc: FormSchemaDocument) -> Dict[str, Any]:
    raw = schema_doc.model_dump()
    sections = raw.get("sections", [])
    if len(sections) < 7:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Form template must retain at least the 7 core assessment sections (additional sections may be added freely).",
        )

    seen_section_ids: set[str] = set()
    for idx, sec in enumerate(sections, start=1):
        sec["section_number"] = idx
        sid = sec["id"].strip()
        if sid in seen_section_ids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Duplicate section ID '{sid}' in form schema.",
            )
        seen_section_ids.add(sid)

        kind = sec["kind"]
        if kind == "FIELD_GROUP":
            if len(sec.get("fields", [])) == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Section '{sec['title']}' must contain at least one configurable field.",
                )
            for f in sec["fields"]:
                clean_opts = [o.strip() for o in f.get("options", []) if o.strip()]
                if f["field_type"] in ("dropdown", "radio") and len(clean_opts) == 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Field '{f['label']}' ({f['field_type']}) requires at least one option.",
                    )
                if f["field_type"] == "binary" and len(clean_opts) != 2:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Binary field '{f['label']}' requires exactly 2 option labels.",
                    )
        elif kind == "DYNAMIC_TABLE":
            if len(sec.get("columns", [])) == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Table section '{sec['title']}' must have at least 1 column.",
                )
            for col in sec["columns"]:
                if col["input_type"] == "dropdown" and len([o for o in col.get("options", []) if o.strip()]) == 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Table column '{col['header']}' (dropdown) requires at least one option.",
                    )
        elif kind == "RATING_MATRIX":
            if len(sec.get("parameters", [])) == 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Rating section '{sec['title']}' must define at least one evaluation parameter.",
                )

    return raw


def _slugify_code(name: str, db: Session) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:48] or "eqpt-form"
    candidate = base
    counter = 2
    while db.scalar(select(FormTemplate).where(FormTemplate.code == candidate)):
        candidate = f"{base}-{counter}"
        counter += 1
    return candidate


def list_templates(db: Session, principal: PrincipalContext, active_only: bool = False) -> list[dict[str, Any]]:
    stmt = select(FormTemplate).order_by(FormTemplate.updated_at.desc())
    if active_only or not principal.is_super_admin:
        # Admins only use published ACTIVE templates when creating distributions
        stmt = stmt.where(
            FormTemplate.status == TemplateStatus.ACTIVE.value,
            FormTemplate.current_published_version_id.is_not(None),
        )

    templates = db.scalars(stmt).all()
    out = []
    for tmpl in templates:
        curr_ver = tmpl.current_version
        ver_count = (
            db.scalar(select(func.count(FormTemplateVersion.id)).where(FormTemplateVersion.template_id == tmpl.id)) or 0
        )
        dist_stmt = (
            select(
                Distribution.id,
                Distribution.reference_code,
                Distribution.equipment_name,
                Distribution.distribution_name,
                Distribution.status,
            )
            .join(FormTemplateVersion, Distribution.template_version_id == FormTemplateVersion.id)
            .where(FormTemplateVersion.template_id == tmpl.id)
            .order_by(Distribution.created_at.desc())
        )
        if principal.is_admin:
            dist_stmt = dist_stmt.where(Distribution.admin_id == principal.user_id)
        dist_rows = db.execute(dist_stmt).all()
        dist_list = [
            {
                "id": did,
                "reference_code": ref,
                "equipment_name": eq_name,
                "distribution_name": d_name,
                "status": d_status,
            }
            for did, ref, eq_name, d_name, d_status in dist_rows
        ]
        dist_count = len(dist_list)
        out.append(
            {
                "id": tmpl.id,
                "code": tmpl.code,
                "name": tmpl.name,
                "description": tmpl.description,
                "status": tmpl.status,
                "current_published_version_id": tmpl.current_published_version_id,
                "current_version_number": curr_ver.version_number if curr_ver else None,
                "published_at": curr_ver.published_at if curr_ver else None,
                "versions_count": ver_count,
                "distributions_count": dist_count,
                "distributions": dist_list,
                "created_at": tmpl.created_at,
                "updated_at": tmpl.updated_at,
            }
        )
    return out


def get_template_detail(db: Session, principal: PrincipalContext, template_id: str) -> dict[str, Any]:
    tmpl = db.get(FormTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form template not found.")
    if not principal.is_super_admin and tmpl.status != TemplateStatus.ACTIVE.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form template not available.")

    versions = [
        {
            "id": v.id,
            "version_number": v.version_number,
            "change_notes": v.change_notes,
            "published_at": v.published_at,
            "published_by": v.published_by,
        }
        for v in tmpl.versions
    ]
    curr_ver = tmpl.current_version

    return {
        "id": tmpl.id,
        "code": tmpl.code,
        "name": tmpl.name,
        "description": tmpl.description,
        "status": tmpl.status,
        "draft_schema_json": tmpl.draft_schema_json if principal.is_super_admin else (curr_ver.schema_json if curr_ver else None),
        "current_published_version_id": tmpl.current_published_version_id,
        "current_published_schema_json": curr_ver.schema_json if curr_ver else None,
        "current_version_number": curr_ver.version_number if curr_ver else None,
        "versions": versions,
        "created_at": tmpl.created_at,
        "updated_at": tmpl.updated_at,
    }


def get_template_version_snapshot(db: Session, version_id: str) -> dict[str, Any]:
    ver = db.get(FormTemplateVersion, version_id)
    if not ver:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Template version not found.")
    tmpl = db.get(FormTemplate, ver.template_id)
    return {
        "id": ver.id,
        "template_id": ver.template_id,
        "template_name": tmpl.name if tmpl else "Template",
        "version_number": ver.version_number,
        "schema_json": ver.schema_json,
        "change_notes": ver.change_notes,
        "published_at": ver.published_at,
    }


def create_template(db: Session, principal: PrincipalContext, payload: CreateTemplateRequest) -> FormTemplate:
    cloned_from_name: Optional[str] = None
    if payload.draft_schema_json:
        schema_dict = validate_and_normalize_schema(payload.draft_schema_json)
    elif payload.source_template_id:
        source = db.get(FormTemplate, payload.source_template_id)
        if not source:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Source form template to copy was not found.",
            )
        source_schema = source.draft_schema_json or (
            source.current_version.schema_json if source.current_version else build_default_seven_section_schema()
        )
        schema_dict = copy.deepcopy(source_schema)
        cloned_from_name = source.name
    else:
        schema_dict = build_default_seven_section_schema()

    code = _slugify_code(payload.name, db)
    tmpl = FormTemplate(
        code=code,
        name=payload.name.strip(),
        description=(payload.description or "").strip(),
        status=TemplateStatus.DRAFT.value,
        draft_schema_json=schema_dict,
        created_by=principal.user_id,
    )
    db.add(tmpl)
    db.flush()

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=None,
        action="FORM_TEMPLATE_CREATED",
        entity_type="FormTemplate",
        entity_id=tmpl.id,
        metadata_json={
            "name": tmpl.name,
            "code": tmpl.code,
            **({"cloned_from": cloned_from_name} if cloned_from_name else {}),
        },
    )
    db.commit()
    db.refresh(tmpl)
    return tmpl


def update_template(
    db: Session, principal: PrincipalContext, template_id: str, payload: UpdateTemplateRequest
) -> FormTemplate:
    tmpl = db.get(FormTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form template not found.")

    if payload.name is not None:
        tmpl.name = payload.name.strip()
    if payload.description is not None:
        tmpl.description = payload.description.strip()
    if payload.draft_schema_json is not None:
        # Modifying draft_schema_json NEVER mutates existing FormTemplateVersion rows!
        tmpl.draft_schema_json = validate_and_normalize_schema(payload.draft_schema_json)
    if payload.status is not None:
        if payload.status == TemplateStatus.ACTIVE.value and not tmpl.current_published_version_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Publish at least one version before activating a template.",
            )
        tmpl.status = payload.status

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=None,
        action="FORM_TEMPLATE_UPDATED",
        entity_type="FormTemplate",
        entity_id=tmpl.id,
        metadata_json={"name": tmpl.name, "status": tmpl.status},
    )
    db.commit()
    db.refresh(tmpl)
    return tmpl


def publish_template_version(
    db: Session,
    principal: PrincipalContext,
    template_id: str,
    change_notes: Optional[str] = None,
) -> FormTemplateVersion:
    tmpl = db.get(FormTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form template not found.")

    # Validate current draft schema thoroughly before snapshotting
    validated = validate_and_normalize_schema(FormSchemaDocument.model_validate(tmpl.draft_schema_json))
    max_ver = (
        db.scalar(
            select(func.max(FormTemplateVersion.version_number)).where(FormTemplateVersion.template_id == tmpl.id)
        )
        or 0
    )
    next_ver = max_ver + 1

    # Deep copy guarantees total immutability
    snapshot = FormTemplateVersion(
        template_id=tmpl.id,
        version_number=next_ver,
        schema_json=copy.deepcopy(validated),
        change_notes=(change_notes or f"Published Version {next_ver}").strip(),
        published_by=principal.user_id,
    )
    db.add(snapshot)
    db.flush()

    tmpl.current_published_version_id = snapshot.id
    tmpl.status = TemplateStatus.ACTIVE.value

    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=None,
        action="FORM_TEMPLATE_PUBLISHED",
        entity_type="FormTemplateVersion",
        entity_id=snapshot.id,
        metadata_json={
            "template_id": tmpl.id,
            "template_name": tmpl.name,
            "version_number": next_ver,
        },
    )
    db.commit()
    db.refresh(snapshot)
    return snapshot


def delete_template(db: Session, principal: PrincipalContext, template_id: str) -> dict[str, Any]:
    """
    Permanently deletes a form template and its unused versions ONLY if no distributions
    or feedback forms reference it (preserving historical submission integrity).
    """
    tmpl = db.get(FormTemplate, template_id)
    if not tmpl:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Form template not found.")

    dist_count = (
        db.scalar(
            select(func.count(Distribution.id))
            .join(FormTemplateVersion, Distribution.template_version_id == FormTemplateVersion.id)
            .where(FormTemplateVersion.template_id == tmpl.id)
        )
        or 0
    )
    if dist_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot delete template '{tmpl.name}' because {dist_count} distribution(s) depend on it. "
                "Deactivate the template instead to preserve historical records."
            ),
        )

    tmpl_name = tmpl.name
    tmpl_code = tmpl.code

    # Break circular FK reference before deleting child version rows and parent template
    tmpl.current_published_version_id = None
    db.flush()

    versions = db.scalars(select(FormTemplateVersion).where(FormTemplateVersion.template_id == tmpl.id)).all()
    for v in versions:
        db.delete(v)
    db.flush()

    db.delete(tmpl)
    log_activity(
        db,
        actor_id=principal.user_id,
        actor_role=principal.role.value,
        admin_scope_id=None,
        action="FORM_TEMPLATE_DELETED",
        entity_type="FormTemplate",
        entity_id=template_id,
        metadata_json={"name": tmpl_name, "code": tmpl_code},
    )
    db.commit()
    return {"deleted": True, "template_id": template_id, "name": tmpl_name}
