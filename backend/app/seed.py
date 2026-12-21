from datetime import date, timedelta
import json
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import PrincipalContext
from app.core.security import hash_password
from app.models.entities import FormTemplate, User, UserRole
from app.schemas.api_schemas import (
    AllocationRuleInput,
    CreateAccountRequest,
    CreateCategoryRequest,
    CreateDistributionRequest,
    CreateTemplateRequest,
    FormSchemaDocument,
)
from app.services import (
    distribution_service,
    equipment_service,
    form_builder_service,
    submission_service,
    user_service,
)

settings = get_settings()


def _seed_operational_org_accounts(db: Session) -> None:
    """
    Idempotently ensures operational Admins (GS OPS, GS BM, SIGS, ARTY, AAD),
    shared Formation Users (Uttar Bharat, MB Area, 14 INF DIV, 50 (I) PARA BDE, MUPSA),
    and Sub-Users under every top-level User exist.
    """
    org_admins = [
        ("gs_ops", "GS OPS", "HQ Central Command - GS OPS"),
        ("gs_bm", "GS BM", "HQ Central Command - GS BM"),
        ("sigs", "SIGS", "HQ Central Command - SIGS"),
        ("arty", "ARTY", "HQ Central Command - ARTY"),
        ("aad", "AAD", "HQ Central Command - AAD"),
    ]
    org_users = [
        ("uttar_bharat", "Uttar Bharat", "Uttar Bharat Area", "sub_ub"),
        ("mb_area", "MB Area", "Madhya Bharat Area", "sub_mb"),
        ("14_inf_div", "14 INF DIV", "14 Infantry Division", "sub_14inf"),
        ("50_para_bde", "50 (I) PARA BDE", "50 (Independent) Parachute Brigade", "sub_50para"),
        ("mupsa", "MUPSA", "MUPSA", "sub_mupsa"),
    ]

    changed = False
    for uname, fname, unit in org_admins:
        if not db.scalar(select(User).where(User.username == uname)):
            db.add(
                User(
                    username=uname,
                    full_name=fname,
                    unit_designation=unit,
                    password_hash=hash_password("Admin@2026!"),
                    role=UserRole.ADMIN.value,
                    created_by_admin_id=None,
                    is_active=True,
                    must_change_password=False,
                )
            )
            changed = True

    user_objs: list[tuple[User, str]] = []
    for uname, fname, unit, sub_prefix in org_users:
        u = db.scalar(select(User).where(User.username == uname))
        if not u:
            u = User(
                username=uname,
                full_name=fname,
                unit_designation=unit,
                password_hash=hash_password("User@2026!"),
                role=UserRole.USER.value,
                created_by_admin_id=None,
                parent_user_id=None,
                is_active=True,
                must_change_password=False,
            )
            db.add(u)
            db.flush()
            changed = True
        user_objs.append((u, sub_prefix))

    # Ensure each of the 5 formation Users has 2 Sub-Users if none exist yet
    for parent_u, sub_prefix in user_objs:
        has_sub = db.scalar(select(User).where(User.parent_user_id == parent_u.id))
        if not has_sub:
            for idx, team_lbl in ((1, "Alpha Detachment"), (2, "Bravo Detachment")):
                sub_uname = f"{sub_prefix}_{idx}"
                if not db.scalar(select(User).where(User.username == sub_uname)):
                    db.add(
                        User(
                            username=sub_uname,
                            full_name=f"{parent_u.full_name} - {team_lbl}",
                            unit_designation=f"{parent_u.unit_designation or parent_u.full_name} ({team_lbl})",
                            password_hash=hash_password("User@2026!"),
                            role=UserRole.USER.value,
                            created_by_admin_id=parent_u.created_by_admin_id,
                            parent_user_id=parent_u.id,
                            is_active=True,
                            must_change_password=False,
                        )
                    )
                    changed = True

    # Flush newly added sub-users so the fallback check below sees them
    if changed:
        db.flush()

    # Also ensure any existing top-level demo User (e.g. user_sig2) has at least 1 Sub-User
    top_users = db.scalars(
        select(User).where(User.role == UserRole.USER.value, User.parent_user_id.is_(None))
    ).all()
    for tu in top_users:
        has_sub = db.scalar(select(User).where(User.parent_user_id == tu.id))
        if not has_sub:
            sub_uname = f"sub_{tu.username}_a"
            if not db.scalar(select(User).where(User.username == sub_uname)):
                db.add(
                    User(
                        username=sub_uname,
                        full_name=f"{tu.full_name} - Detachment Alpha",
                        unit_designation=f"{tu.unit_designation or tu.full_name} (Detachment Alpha)",
                        password_hash=hash_password("User@2026!"),
                        role=UserRole.USER.value,
                        created_by_admin_id=tu.created_by_admin_id,
                        parent_user_id=tu.id,
                        is_active=True,
                        must_change_password=False,
                    )
                )
                changed = True

    if changed:
        db.commit()


def initialize_database_seed(db: Session, include_demo_override: bool | None = None) -> None:
    # 1. Ensure initial Super Admin exists
    super_admin = db.scalar(select(User).where(User.role == UserRole.SUPER_ADMIN.value))
    if not super_admin:
        super_admin = User(
            username=settings.INITIAL_SUPERADMIN_USERNAME,
            full_name=settings.INITIAL_SUPERADMIN_FULLNAME,
            email="superadmin@efams.army.mil",
            unit_designation="HQ Central Command - Systems Directorate",
            password_hash=hash_password(settings.INITIAL_SUPERADMIN_PASSWORD),
            role=UserRole.SUPER_ADMIN.value,
            is_active=True,
        )
        db.add(super_admin)
        db.commit()
        db.refresh(super_admin)

    sa_principal = PrincipalContext(
        user_id=super_admin.id,
        username=super_admin.username,
        full_name=super_admin.full_name,
        role=UserRole.SUPER_ADMIN,
        admin_scope_id=None,
        session_id="seed-session",
    )

    # 2. Seed Forms from app/seeded_forms.json (if present), else default 7-section blueprint
    tmpl = db.scalar(select(FormTemplate))
    if not tmpl:
        seeded_forms_path = Path(__file__).resolve().parent / "seeded_forms.json"
        if seeded_forms_path.is_file():
            exported_forms = json.loads(seeded_forms_path.read_text(encoding="utf-8"))
            for idx_f, f_def in enumerate(exported_forms):
                created_t = form_builder_service.create_template(
                    db,
                    sa_principal,
                    CreateTemplateRequest(
                        name=f_def["name"],
                        description=f_def.get("description", ""),
                        draft_schema_json=FormSchemaDocument(**f_def["schema_json"]),
                    ),
                )
                form_builder_service.publish_template_version(
                    db,
                    sa_principal,
                    created_t.id,
                    change_notes="Published seeded assessment form",
                )
                if idx_f == 0:
                    tmpl = created_t
        if not tmpl:
            tmpl = form_builder_service.create_template(
                db,
                sa_principal,
                CreateTemplateRequest(
                    name="Standard FD FMN Equipment Exploitation & Assessment Form",
                    description="Official 7-section field formation equipment evaluation & CO/CSO recommendation template.",
                ),
            )
            form_builder_service.publish_template_version(
                db,
                sa_principal,
                tmpl.id,
                change_notes="Initial Version 1 — Baseline 7-Section CCOR & CO/CSO Assessment Schema",
            )

    should_seed_demo = settings.SEED_DEMO_DATA if include_demo_override is None else include_demo_override
    if not should_seed_demo:
        return
    existing_admin = db.scalar(select(User).where(User.role == UserRole.ADMIN.value))
    if existing_admin is not None:
        _seed_operational_org_accounts(db)
        return

    # 3. Seed realistic multi-admin operational data (all stored as genuine DB records)
    admin_a = user_service.create_admin_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="admin_signals",
            full_name="Col R.S. Rathore (Signals)",
            email="signals.admin@efams.army.mil",
            contact_info="ASCON 44210",
            unit_designation="Central Command Signals Regiment",
            password="Admin@2026!",
        ),
    )
    admin_b = user_service.create_admin_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="admin_infantry",
            full_name="Col V.K. Kulkarni (Infantry Eqpt)",
            email="infantry.admin@efams.army.mil",
            contact_info="ASCON 44890",
            unit_designation="Infantry Trials & Assessment Wing",
            password="Admin@2026!",
        ),
    )

    adm_a_ctx = PrincipalContext(
        user_id=admin_a.id,
        username=admin_a.username,
        full_name=admin_a.full_name,
        role=UserRole.ADMIN,
        admin_scope_id=admin_a.id,
        session_id="seed-a",
    )
    adm_b_ctx = PrincipalContext(
        user_id=admin_b.id,
        username=admin_b.username,
        full_name=admin_b.full_name,
        role=UserRole.ADMIN,
        admin_scope_id=admin_b.id,
        session_id="seed-b",
    )

    # Categories for Admin A (Signals)
    cat_comm = equipment_service.create_category(
        db,
        adm_a_ctx,
        CreateCategoryRequest(
            name="Communication Equipment",
            description="Software Defined Radios, tactical relays, encryption terminals.",
        ),
    )
    cat_surv = equipment_service.create_category(
        db,
        adm_a_ctx,
        CreateCategoryRequest(
            name="Surveillance & EW Equipment",
            description="Battlefield surveillance radars, spectrum monitors, and tactical UAV links.",
        ),
    )

    # Categories for Admin B (Infantry)
    cat_optics = equipment_service.create_category(
        db,
        adm_b_ctx,
        CreateCategoryRequest(
            name="Electro-Optics & Night Sight Equipment",
            description="Thermal weapon sights, passive night vision binoculars, laser rangefinders.",
        ),
    )

    # Users under Admin A
    user_a1 = user_service.create_user_account(
        db,
        adm_a_ctx,
        CreateAccountRequest(
            username="user_sig1",
            full_name="Maj A. Sharma",
            email="maj.sharma@efams.army.mil",
            unit_designation="14 Corps Signal Detachment",
            password="User@2026!",
        ),
    )
    user_a2 = user_service.create_user_account(
        db,
        adm_a_ctx,
        CreateAccountRequest(
            username="user_sig2",
            full_name="Capt P. Nair",
            email="capt.nair@efams.army.mil",
            unit_designation="6 Mountain Div Signal Regt",
            password="User@2026!",
        ),
    )

    # Users under Admin B
    user_b1 = user_service.create_user_account(
        db,
        adm_b_ctx,
        CreateAccountRequest(
            username="user_inf1",
            full_name="Maj D. Chauhan",
            email="maj.chauhan@efams.army.mil",
            unit_designation="9 Para / Trials Cell",
            password="User@2026!",
        ),
    )

    # Dummy Sub-Users (created by Super Admin under respective Users)
    sub_a1 = user_service.create_user_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="sub_sig1_a",
            full_name="Sub R.K. Verma",
            contact_info="ASCON 44215",
            unit_designation="14 Corps Signal Det — Radio Sec",
            password="User@2026!",
            admin_id=admin_a.id,
            parent_user_id=user_a1.id,
        ),
    )
    user_service.create_user_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="sub_sig1_b",
            full_name="Nb Sub M. Singh",
            contact_info="ASCON 44218",
            unit_designation="14 Corps Signal Det — Relay Sec",
            password="User@2026!",
            admin_id=admin_a.id,
            parent_user_id=user_a1.id,
        ),
    )
    user_service.create_user_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="sub_sig2_a",
            full_name="Hav S. Yadav",
            contact_info="ASCON 44312",
            unit_designation="6 Mtn Div Sig — Radar Det",
            password="User@2026!",
            admin_id=admin_a.id,
            parent_user_id=user_a2.id,
        ),
    )
    sub_b1 = user_service.create_user_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="sub_inf1_a",
            full_name="Sub A.K. Rawat",
            contact_info="ASCON 44895",
            unit_designation="9 Para — Alpha Team",
            password="User@2026!",
            admin_id=admin_b.id,
            parent_user_id=user_b1.id,
        ),
    )
    user_service.create_user_account(
        db,
        sa_principal,
        CreateAccountRequest(
            username="sub_inf1_b",
            full_name="Hav V. Patil",
            contact_info="ASCON 44899",
            unit_designation="9 Para — Bravo Team",
            password="User@2026!",
            admin_id=admin_b.id,
            parent_user_id=user_b1.id,
        ),
    )

    today = date.today()

    # Distributions for Admin A
    dist_sdr = distribution_service.create_distribution(
        db,
        adm_a_ctx,
        CreateDistributionRequest(
            distribution_name="Q3 Tactical VHF/UHF SDR Field Exploitation",
            equipment_name="Manpack Tactical SDR Mk-II",
            equipment_category_id=cat_comm.id,
            equipment_description="Dual-band frequency-hopping encrypted tactical transceiver with GNSS.",
            total_quantity=12,
            template_id=tmpl.id,
            identifier_prefix="SDR-MK2",
            distribution_date=today - timedelta(days=24),
            remarks="Priority exploitation in mountainous & semi-arid sectors.",
            allocations=[
                AllocationRuleInput(user_id=user_a1.id, start_sequence=1, end_sequence=6),
                AllocationRuleInput(user_id=sub_a1.id, start_sequence=7, end_sequence=7),
                AllocationRuleInput(user_id=user_a2.id, start_sequence=8, end_sequence=12),
            ],
        ),
    )

    dist_bfsr = distribution_service.create_distribution(
        db,
        adm_a_ctx,
        CreateDistributionRequest(
            distribution_name="Short-Range BFSR Border Sector Induction",
            equipment_name="Battlefield Surveillance Radar SR-X",
            equipment_category_id=cat_surv.id,
            equipment_description="Man-portable Doppler surveillance radar for forward observation posts.",
            total_quantity=6,
            template_id=tmpl.id,
            identifier_prefix="BFSR-SRX",
            distribution_date=today - timedelta(days=10),
            allocations=[
                AllocationRuleInput(user_id=user_a1.id, start_sequence=1, end_sequence=3),
                AllocationRuleInput(user_id=user_a2.id, start_sequence=4, end_sequence=6),
            ],
        ),
    )

    # Distribution for Admin B
    dist_ti = distribution_service.create_distribution(
        db,
        adm_b_ctx,
        CreateDistributionRequest(
            distribution_name="Uncooled Thermal Weapon Sight Batch-IV",
            equipment_name="TI Weapon Sight TWS-640",
            equipment_category_id=cat_optics.id,
            equipment_description="Lightweight uncooled thermal sight for assault rifles and LMG.",
            total_quantity=8,
            template_id=tmpl.id,
            identifier_prefix="TWS640",
            distribution_date=today - timedelta(days=16),
            allocations=[
                AllocationRuleInput(user_id=user_b1.id, start_sequence=1, end_sequence=7),
                AllocationRuleInput(user_id=sub_b1.id, start_sequence=8, end_sequence=8),
            ],
        ),
    )

    # Submit sample genuine evaluations so dashboards/analytics have real submitted & pending records
    sample_response = {
        "sections": {
            "basic_details": {
                "receipt_month_year": today.strftime("%Y-%m"),
                "eqpt_qty_exploited": 6,
                "terrain_climate_conditions": "High Altitude / Extreme Cold",
            },
            "present_serviceability": {
                "text": "Unit fully serviceable after 320 hours of continuous field operation at 14,000 ft. Zero transceiver lockups; antenna coupler boot shows minor wear."
            },
            "ccor_comparison_matrix": {
                "cells": {
                    "ccor_range_accuracy": {
                        "col_existing_eqpt": "12 km LOS voice",
                        "col_new_eqpt": "21 km LOS voice + data",
                        "col_remarks": "Exceeds CCOR threshold",
                    },
                    "ccor_mobility_weight": {
                        "col_existing_eqpt": "7.8 kg with battery",
                        "col_new_eqpt": "4.9 kg with Li-Ion pack",
                        "col_remarks": "Significant load reduction for patrols",
                    },
                    "ccor_power_endurance": {
                        "col_existing_eqpt": "8 hrs duty cycle",
                        "col_new_eqpt": "16.5 hrs at -15C",
                        "col_remarks": "Cold-weather endurance verified",
                    },
                    "ccor_ruggedness": {
                        "col_existing_eqpt": "IP65 splash resistant",
                        "col_new_eqpt": "IP67 submersible / MIL-STD-810H",
                        "col_remarks": "Passed snow & dust ingress checks",
                    },
                }
            },
            "major_advantages": {
                "text": "Fast ECCM frequency hopping synchronization under jamming; 37% lighter manpack footprint; intuitive backlit keypad usable with tactical gloves."
            },
            "major_disadvantages": {
                "text": "Battery release latch requires high thumb pressure in sub-zero temperatures; handset audio connector cap tether is thin."
            },
            "improvement_recommendations": {
                "cells": {
                    "imp_hardware": {
                        "col_deficiency": "Stiff battery latch below -10C",
                        "col_proposed_mod": "Provide enlarged knurled steel cam latch",
                        "col_priority": "High",
                    },
                    "imp_interface": {
                        "col_deficiency": "Menu contrast under direct snow glare",
                        "col_proposed_mod": "Add high-contrast amber daylight profile",
                        "col_priority": "Moderate",
                    },
                    "imp_sustainment": {
                        "col_deficiency": "Field charger charges 2 packs at once",
                        "col_proposed_mod": "Supply 6-bay ruggedized squad charger",
                        "col_priority": "High",
                    },
                }
            },
            "co_cso_recommendations": {
                "ratings": {
                    "eval_op_effectiveness": 5,
                    "eval_reliability": 4,
                    "eval_ease_maintenance": 4,
                    "eval_overall_perf": 5,
                }
            },
        }
    }

    # Ensure sample_response satisfies every section/field/table/rating in the active seeded template schema
    active_schema = (tmpl.current_version.schema_json if tmpl.current_version else tmpl.draft_schema_json) or {}
    secs_map = sample_response["sections"]
    for sec in active_schema.get("sections", []):
        sid = sec["id"]
        kind = sec["kind"]
        if kind == "FIELD_GROUP":
            f_vals = dict(secs_map.get(sid) or {})
            for fld in sec.get("fields", []):
                if fld["id"] not in f_vals or f_vals[fld["id"]] in (None, ""):
                    ft = fld["field_type"]
                    if ft == "month_year":
                        f_vals[fld["id"]] = today.strftime("%Y-%m")
                    elif ft == "date":
                        f_vals[fld["id"]] = today.isoformat()
                    elif ft == "number":
                        f_vals[fld["id"]] = 6
                    elif ft in ("dropdown", "radio", "binary") and fld.get("options"):
                        f_vals[fld["id"]] = fld["options"][0]
                    else:
                        f_vals[fld["id"]] = "Operational Trial Data"
            secs_map[sid] = f_vals
        elif kind == "LONG_TEXT":
            if sid not in secs_map or not (secs_map[sid].get("text") if isinstance(secs_map[sid], dict) else secs_map[sid]):
                secs_map[sid] = {"text": "Recommended for operational induction subject to routine sustainment."}
        elif kind == "DYNAMIC_TABLE":
            existing_cells = dict((secs_map.get(sid) or {}).get("cells") or {})
            defined_rows = sec.get("rows", [])
            defined_cols = sec.get("columns", [])
            if defined_rows:
                for row in defined_rows:
                    r_cells = dict(existing_cells.get(row["id"]) or {})
                    for col in defined_cols:
                        if col["id"] not in r_cells or r_cells[col["id"]] in (None, ""):
                            if col["input_type"] == "number":
                                r_cells[col["id"]] = 5
                            elif col["input_type"] == "dropdown" and col.get("options"):
                                r_cells[col["id"]] = col["options"][0]
                            else:
                                r_cells[col["id"]] = "Satisfactory"
                    existing_cells[row["id"]] = r_cells
            else:
                if not existing_cells:
                    row_obj = {}
                    if (sec.get("row_header_label") or "").strip():
                        row_obj["__row_label__"] = "Core Parameter"
                    for col in defined_cols:
                        if col["input_type"] == "number":
                            row_obj[col["id"]] = 5
                        elif col["input_type"] == "dropdown" and col.get("options"):
                            row_obj[col["id"]] = col["options"][0]
                        else:
                            row_obj[col["id"]] = "Meets operational requirement"
                    existing_cells["open_row_1"] = row_obj
            secs_map[sid] = {"cells": existing_cells}
        elif kind == "RATING_MATRIX":
            r_vals = dict((secs_map.get(sid) or {}).get("ratings") or {})
            for p in sec.get("parameters", []):
                if p["id"] not in r_vals or r_vals[p["id"]] is None:
                    r_vals[p["id"]] = 4
            secs_map[sid] = {"ratings": r_vals}

    u_a1_ctx = PrincipalContext(
        user_id=user_a1.id,
        username=user_a1.username,
        full_name=user_a1.full_name,
        role=UserRole.USER,
        admin_scope_id=admin_a.id,
        session_id="seed-ua1",
    )
    u_a2_ctx = PrincipalContext(
        user_id=user_a2.id,
        username=user_a2.username,
        full_name=user_a2.full_name,
        role=UserRole.USER,
        admin_scope_id=admin_a.id,
        session_id="seed-ua2",
    )
    u_b1_ctx = PrincipalContext(
        user_id=user_b1.id,
        username=user_b1.username,
        full_name=user_b1.full_name,
        role=UserRole.USER,
        admin_scope_id=admin_b.id,
        session_id="seed-ub1",
    )

    # Submit 4 of Maj Sharma's SDR forms + save 1 as draft
    for item in dist_sdr["items"][:4]:
        submission_service.submit_final_feedback(
            db, u_a1_ctx, item["feedback_form_id"], sample_response, confirm_final_lock=True
        )
    submission_service.save_feedback_draft(db, u_a1_ctx, dist_sdr["items"][4]["feedback_form_id"], sample_response)

    # Submit 2 of Capt Nair's SDR forms + 1 BFSR form
    for item in dist_sdr["items"][7:9]:
        submission_service.submit_final_feedback(
            db, u_a2_ctx, item["feedback_form_id"], sample_response, confirm_final_lock=True
        )
    submission_service.submit_final_feedback(
        db, u_a2_ctx, dist_bfsr["items"][3]["feedback_form_id"], sample_response, confirm_final_lock=True
    )

    # Submit 5 of Maj Chauhan's TWS forms under Admin B
    for item in dist_ti["items"][:5]:
        submission_service.submit_final_feedback(
            db, u_b1_ctx, item["feedback_form_id"], sample_response, confirm_final_lock=True
        )

    # 4. Also seed operational Admins, shared Formation Users, and Sub-Users
    _seed_operational_org_accounts(db)
