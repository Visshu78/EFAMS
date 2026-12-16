"""
Comprehensive Automated Platform Verification Suite for EFAMS.
Covers: Auth & Session Revocation, RBAC, Multi-Admin Isolation, Dynamic Form Builder + Custom Sections,
Immutable Versioning, 100-Unit Atomic Distributions, Bulk Assignment, Dynamic 7+ Section Validation,
Permanent Locking + SHA-256 Integrity, Live Dashboards & 10-Day Trends, CSV/Excel Exports,
Printable PDF + OpenCV Fiducial Alignment & OMR, and AI Summary Coverage Tracking.
"""

import io
import os
from datetime import date, datetime, timedelta, timezone

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ["SEED_DEMO_DATA"] = "false"

from app.core.database import Base, get_db
from app.core.deps import _auth_attempts
from app.main import app
from app.models.entities import AISummaryRecord, Distribution, FeedbackSubmission
from app.seed import initialize_database_seed
from app.services.form_builder_service import build_default_seven_section_schema
from app.services.printable_form_service import (
    align_scan_with_fiducials,
    build_form_pages_and_zones,
    crop_has_handwriting_ink,
    decode_uploaded_document_to_images,
    generate_synthetic_handwritten_scan,
    read_omr_rating_bubbles,
)


@pytest.fixture()
def env():
    _auth_attempts.clear()
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    with TestingSessionLocal() as db:
        initialize_database_seed(db, include_demo_override=False)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, TestingSessionLocal
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=test_engine)


def login_headers(client: TestClient, username: str, password: str) -> dict[str, str]:
    r = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def valid_seven_section_payload() -> dict:
    return {
        "sections": {
            "basic_details": {
                "receipt_month_year": "2026-10",
                "eqpt_qty_exploited": 10,
                "terrain_climate_conditions": "High Altitude / Extreme Cold",
            },
            "present_serviceability": {"text": "Serviceable across 250 hours of field exploitation."},
            "ccor_comparison_matrix": {
                "cells": {
                    "ccor_range_accuracy": {
                        "col_existing_eqpt": "12 km",
                        "col_new_eqpt": "21 km",
                        "col_remarks": "Exceeds CCOR",
                    },
                    "ccor_mobility_weight": {
                        "col_existing_eqpt": "7.8 kg",
                        "col_new_eqpt": "4.9 kg",
                        "col_remarks": "Lighter",
                    },
                    "ccor_power_endurance": {
                        "col_existing_eqpt": "8 hrs",
                        "col_new_eqpt": "16 hrs",
                        "col_remarks": "Verified",
                    },
                    "ccor_ruggedness": {
                        "col_existing_eqpt": "IP65",
                        "col_new_eqpt": "IP67",
                        "col_remarks": "Passed",
                    },
                }
            },
            "major_advantages": {"text": "Lightweight manpack with rapid ECCM synchronization."},
            "major_disadvantages": {"text": "Battery latch stiff in sub-zero gloves."},
            "improvement_recommendations": {
                "cells": {
                    "imp_hardware": {
                        "col_deficiency": "Stiff latch",
                        "col_proposed_mod": "Knurled cam lever",
                        "col_priority": "High",
                    },
                    "imp_interface": {
                        "col_deficiency": "Snow glare",
                        "col_proposed_mod": "Amber contrast mode",
                        "col_priority": "Moderate",
                    },
                    "imp_sustainment": {
                        "col_deficiency": "2-bay charger",
                        "col_proposed_mod": "6-bay squad charger",
                        "col_priority": "Low",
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


def seed_two_admins_and_users(client: TestClient):
    sa_h = login_headers(client, "superadmin", "SuperAdmin@2026!")
    adm_a = client.post(
        "/api/v1/admins",
        headers=sa_h,
        json={"username": "adm_a", "full_name": "Col A", "password": "Password@123"},
    ).json()
    adm_b = client.post(
        "/api/v1/admins",
        headers=sa_h,
        json={"username": "adm_b", "full_name": "Col B", "password": "Password@123"},
    ).json()
    a_h = login_headers(client, "adm_a", "Password@123")
    b_h = login_headers(client, "adm_b", "Password@123")

    cat_a = client.post("/api/v1/categories", headers=a_h, json={"name": "Signals"}).json()
    cat_b = client.post("/api/v1/categories", headers=b_h, json={"name": "Optics"}).json()

    u_a1 = client.post(
        "/api/v1/users",
        headers=a_h,
        json={"username": "u_a1", "full_name": "Maj A1", "password": "Password@123"},
    ).json()
    u_a2 = client.post(
        "/api/v1/users",
        headers=a_h,
        json={"username": "u_a2", "full_name": "Capt A2", "password": "Password@123"},
    ).json()
    u_b1 = client.post(
        "/api/v1/users",
        headers=b_h,
        json={"username": "u_b1", "full_name": "Maj B1", "password": "Password@123"},
    ).json()

    tmpl_id = client.get("/api/v1/form-templates?active_only=true", headers=a_h).json()["items"][0]["id"]
    return {
        "sa_h": sa_h,
        "a_h": a_h,
        "b_h": b_h,
        "adm_a": adm_a,
        "adm_b": adm_b,
        "cat_a": cat_a,
        "cat_b": cat_b,
        "u_a1": u_a1,
        "u_a2": u_a2,
        "u_b1": u_b1,
        "tmpl_id": tmpl_id,
    }


def test_01_authentication_jwt_rotation_and_revocation(env):
    client, _ = env
    assert client.post("/api/v1/auth/login", json={"username": "superadmin", "password": "wrong"}).status_code == 401
    login_res = client.post("/api/v1/auth/login", json={"username": "superadmin", "password": "SuperAdmin@2026!"})
    assert login_res.status_code == 200
    old_refresh = login_res.json()["refresh_token"]

    # Rotate refresh token
    rot = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert rot.status_code == 200
    new_access = rot.json()["access_token"]
    # Old refresh token must no longer work
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh}).status_code == 401

    # Logout immediately revokes the session & access token
    headers = {"Authorization": f"Bearer {new_access}"}
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 200
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_02_rbac_cross_role_access_denied(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    u_h = login_headers(client, "u_a1", "Password@123")

    assert client.get("/api/v1/dashboard/super-admin").status_code == 401
    assert client.get("/api/v1/admins", headers=ctx["a_h"]).status_code == 403
    assert client.post("/api/v1/form-templates", headers=ctx["a_h"], json={"name": "Nope"}).status_code == 403
    assert client.get("/api/v1/dashboard/admin", headers=u_h).status_code == 403
    assert client.get("/api/v1/distributions", headers=u_h).status_code == 403
    assert client.get("/api/v1/submissions", headers=u_h).status_code == 403


def test_03_multi_admin_strict_data_isolation(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)

    dist_b = client.post(
        "/api/v1/distributions",
        headers=ctx["b_h"],
        json={
            "distribution_name": "Bravo Optics",
            "equipment_name": "TWS-640",
            "equipment_category_id": ctx["cat_b"]["id"],
            "total_quantity": 3,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_b1"]["id"],
        },
    ).json()

    # Admin A cannot read or edit Admin B's users, categories, or distributions
    assert client.get(f"/api/v1/users/{ctx['u_b1']['id']}", headers=ctx["a_h"]).status_code == 404
    assert client.patch(f"/api/v1/categories/{ctx['cat_b']['id']}", headers=ctx["a_h"], json={"name": "Hijack"}).status_code == 404
    assert client.get(f"/api/v1/distributions/{dist_b['id']}", headers=ctx["a_h"]).status_code == 404
    # Admin A cannot assign Admin B's user
    bad_dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Cross Assign",
            "equipment_name": "Radio",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_b1"]["id"],
        },
    )
    assert bad_dist.status_code == 400


def test_04_dynamic_form_builder_custom_sections_and_validation(env):
    client, _ = env
    sa_h = login_headers(client, "superadmin", "SuperAdmin@2026!")

    created = client.post("/api/v1/form-templates", headers=sa_h, json={"name": "Custom Trials Form"}).json()
    schema = created["draft_schema_json"]
    assert len(schema["sections"]) == 7

    # Add custom Section 8 (Long Text) and Section 9 (Rating Matrix)
    schema["sections"].append(
        {
            "id": "custom_sec_8",
            "section_number": 8,
            "kind": "LONG_TEXT",
            "is_core": False,
            "title": "Cold Weather Storage Remarks",
            "required": True,
            "fields": [],
            "rows": [],
            "columns": [],
            "parameters": [],
        }
    )
    schema["sections"].append(
        {
            "id": "custom_sec_9",
            "section_number": 9,
            "kind": "RATING_MATRIX",
            "is_core": False,
            "title": "Transportability Rating",
            "required": True,
            "fields": [],
            "rows": [],
            "columns": [],
            "parameters": [{"id": "trans_air", "label": "Heli-Lift Portability", "required": True}],
        }
    )
    upd = client.patch(f"/api/v1/form-templates/{created['id']}", headers=sa_h, json={"draft_schema_json": schema})
    assert upd.status_code == 200
    assert len(upd.json()["draft_schema_json"]["sections"]) == 9

    pub = client.post(f"/api/v1/form-templates/{created['id']}/publish", headers=sa_h, json={"change_notes": "v1 9-sec"})
    assert pub.status_code == 200
    assert pub.json()["version_number"] == 1

    # Deleting an unused published template succeeds cleanly
    del_res = client.delete(f"/api/v1/form-templates/{created['id']}", headers=sa_h)
    assert del_res.status_code == 200 and del_res.json()["deleted"] is True


def test_05_immutable_template_versioning_across_distributions(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)

    d1 = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Batch V1",
            "equipment_name": "Radio V1",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    assert d1["template_version_number"] == 1

    # Super Admin publishes v2
    pub2 = client.post(
        f"/api/v1/form-templates/{ctx['tmpl_id']}/publish",
        headers=ctx["sa_h"],
        json={"change_notes": "v2 release"},
    )
    assert pub2.status_code == 200 and pub2.json()["version_number"] == 2

    d2 = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Batch V2",
            "equipment_name": "Radio V2",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    assert d2["template_version_number"] == 2
    # Existing d1 remains permanently locked to v1
    d1_check = client.get(f"/api/v1/distributions/{d1['id']}", headers=ctx["a_h"]).json()
    assert d1_check["template_version_number"] == 1


def test_06_atomic_100_unit_distribution_and_bulk_assignment(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)

    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "100-Unit Field Issue",
            "equipment_name": "SDR Mk-II",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 100,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "allocations": [
                {"user_id": ctx["u_a1"]["id"], "start_sequence": 1, "end_sequence": 60},
                {"user_id": ctx["u_a2"]["id"], "start_sequence": 61, "end_sequence": 100},
            ],
        },
    ).json()
    assert dist["total_quantity"] == 100
    assert len(dist["items"]) == 100

    # Range bulk reassignment (10 items moved from u_a1 -> u_a2)
    res = client.post(
        f"/api/v1/distributions/{dist['id']}/bulk-assign",
        headers=ctx["a_h"],
        json={"user_id": ctx["u_a2"]["id"], "start_sequence": 51, "end_sequence": 60},
    )
    assert res.status_code == 200 and res.json()["reassigned_count"] == 10

    u_a1_h = login_headers(client, "u_a1", "Password@123")
    assert len(client.get("/api/v1/my-forms", headers=u_a1_h).json()["items"]) == 50


def test_07_user_form_validation_and_rating_bounds(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Validation Batch",
            "equipment_name": "Radar SR-X",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 1,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    form_id = dist["items"][0]["feedback_form_id"]
    u_a1_h = login_headers(client, "u_a1", "Password@123")

    # Rating out of bounds (6 and 0) must fail 422
    bad_hi = valid_seven_section_payload()
    bad_hi["sections"]["co_cso_recommendations"]["ratings"]["eval_reliability"] = 6
    assert client.post(
        f"/api/v1/feedback-forms/{form_id}/submit",
        headers=u_a1_h,
        json={"response_json": bad_hi, "confirm_final_lock": True},
    ).status_code == 422

    bad_lo = valid_seven_section_payload()
    bad_lo["sections"]["co_cso_recommendations"]["ratings"]["eval_reliability"] = 0
    assert client.post(
        f"/api/v1/feedback-forms/{form_id}/submit",
        headers=u_a1_h,
        json={"response_json": bad_lo, "confirm_final_lock": True},
    ).status_code == 422

    # Missing mandatory text section must fail 422
    bad_txt = valid_seven_section_payload()
    bad_txt["sections"]["major_advantages"]["text"] = "   "
    assert client.post(
        f"/api/v1/feedback-forms/{form_id}/submit",
        headers=u_a1_h,
        json={"response_json": bad_txt, "confirm_final_lock": True},
    ).status_code == 422


def test_08_draft_save_final_submission_lock_and_sha256_integrity(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Lock Test",
            "equipment_name": "Radar SR-X",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 1,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    form_id = dist["items"][0]["feedback_form_id"]
    u_a1_h = login_headers(client, "u_a1", "Password@123")
    payload = valid_seven_section_payload()

    # Draft save -> IN_PROGRESS
    draft = client.put(f"/api/v1/feedback-forms/{form_id}/draft", headers=u_a1_h, json={"response_json": payload})
    assert draft.status_code == 200 and draft.json()["status"] == "IN_PROGRESS"

    # Final Submit -> SUBMITTED + 64-char SHA-256 + Distribution COMPLETED
    sub = client.post(
        f"/api/v1/feedback-forms/{form_id}/submit",
        headers=u_a1_h,
        json={"response_json": payload, "confirm_final_lock": True, "source_mode": "OCR_ASSISTED"},
    )
    assert sub.status_code == 201
    assert len(sub.json()["integrity_checksum"]) == 64

    # Post-submit mutation & duplicate submit rejected with 409
    assert client.post(
        f"/api/v1/feedback-forms/{form_id}/submit",
        headers=u_a1_h,
        json={"response_json": payload, "confirm_final_lock": True},
    ).status_code == 409
    assert client.put(
        f"/api/v1/feedback-forms/{form_id}/draft", headers=u_a1_h, json={"response_json": payload}
    ).status_code == 409

    # Distribution auto-promotes to COMPLETED
    d_after = client.get(f"/api/v1/distributions/{dist['id']}", headers=ctx["a_h"]).json()
    assert d_after["status"] == "COMPLETED"


def test_09_dashboards_and_10_day_trends_accuracy(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Dash Test",
            "equipment_name": "SDR",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    u_a1_h = login_headers(client, "u_a1", "Password@123")
    client.post(
        f"/api/v1/feedback-forms/{dist['items'][0]['feedback_form_id']}/submit",
        headers=u_a1_h,
        json={"response_json": valid_seven_section_payload(), "confirm_final_lock": True},
    )

    sa_dash = client.get("/api/v1/dashboard/super-admin", headers=ctx["sa_h"]).json()
    assert sa_dash["kpis"]["total_equipment_items"] == 2
    assert sa_dash["kpis"]["total_submissions"] == 1
    assert len(sa_dash["submission_trends"]) == 10
    assert sa_dash["submission_trends"][-1]["cumulative"] == 1


def test_10_role_scoped_csv_and_excel_exports(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    dist_a = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Alpha Radio",
            "equipment_name": "ALPHA-99",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()

    csv_b = client.get("/api/v1/submissions/export?format=csv", headers=ctx["b_h"])
    assert csv_b.status_code == 200
    assert "ALPHA-99" not in csv_b.text

    xlsx_a = client.get("/api/v1/submissions/export?format=xlsx", headers=ctx["a_h"])
    assert xlsx_a.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_a.content))
    ws = wb.active
    assert ws.max_row == 3  # 1 header + 2 equipment rows


def test_11_printable_pdf_and_opencv_fiducial_omr_pipeline(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "OCR Test",
            "equipment_name": "SDR Mk-II",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 1,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    form_id = dist["items"][0]["feedback_form_id"]
    u_a1_h = login_headers(client, "u_a1", "Password@123")

    blank_pdf = client.get(f"/api/v1/feedback-forms/{form_id}/printable-pdf", headers=u_a1_h)
    assert blank_pdf.status_code == 200 and blank_pdf.content[:4] == b"%PDF"

    # Synthetic handwritten scan -> OpenCV fiducial alignment + ink check + OMR rating verification
    schema = build_default_seven_section_schema()
    meta = {"form_reference": "FBF-1", "equipment_name": "SDR", "equipment_identifier": "SDR-001", "version_number": "1"}
    payload = valid_seven_section_payload()
    filled_pdf = generate_synthetic_handwritten_scan(schema, meta, payload)

    pages = decode_uploaded_document_to_images(filled_pdf, "scan.pdf")
    _, zones = build_form_pages_and_zones(schema, meta)
    aligned = []
    for p in pages:
        warped, found = align_scan_with_fiducials(p)
        assert found is True
        aligned.append(warped)

    # Verify all 4 OMR 1-5 ratings match ground truth (5, 4, 4, 5) at 100% accuracy
    omr_results = {}
    filled_text_zones = 0
    for z in zones:
        if z["zone_type"] == "OMR_RATING":
            omr_results[z["param_id"]] = read_omr_rating_bubbles(aligned[z["page"]], z["bubbles"])
        else:
            x1, y1, x2, y2 = z["bbox"]
            if crop_has_handwriting_ink(aligned[z["page"]][y1:y2, x1:x2]):
                filled_text_zones += 1

    assert omr_results == payload["sections"]["co_cso_recommendations"]["ratings"]
    assert filled_text_zones >= 20  # Every filled text/table zone detected!


def test_12_ai_summary_persistence_and_new_submissions_hint(env):
    client, SessionMaker = env
    ctx = seed_two_admins_and_users(client)
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Summary Hint Test",
            "equipment_name": "SDR",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "default_user_id": ctx["u_a1"]["id"],
        },
    ).json()
    u_a1_h = login_headers(client, "u_a1", "Password@123")

    # Submit Form #1
    client.post(
        f"/api/v1/feedback-forms/{dist['items'][0]['feedback_form_id']}/submit",
        headers=u_a1_h,
        json={"response_json": valid_seven_section_payload(), "confirm_final_lock": True},
    )

    # Before any summary exists
    latest0 = client.get("/api/v1/analytics/ai-summary/latest", headers=ctx["a_h"]).json()
    assert latest0["has_previous_summary"] is False

    # Persist a summary record covering Form #1
    with SessionMaker() as db:
        sub1 = db.query(FeedbackSubmission).first()
        rec = AISummaryRecord(
            admin_scope_id=ctx["adm_a"]["id"],
            generated_by_id=ctx["adm_a"]["id"],
            covered_until_at=sub1.submitted_at,
            submissions_analyzed=1,
            equipment_covered_json=["SDR (Signals)"],
            average_ratings_json={"Overall Perf": 5.0},
            summary_json={"executive_overview": "Strong field reliability."},
            elapsed_seconds=2,
        )
        db.add(rec)
        db.commit()

    latest1 = client.get("/api/v1/analytics/ai-summary/latest", headers=ctx["a_h"]).json()
    assert latest1["has_previous_summary"] is True
    assert latest1["new_submissions_since"] == 0

    # Submit Form #2 -> new_submissions_since must automatically jump to 1!
    client.post(
        f"/api/v1/feedback-forms/{dist['items'][1]['feedback_form_id']}/submit",
        headers=u_a1_h,
        json={"response_json": valid_seven_section_payload(), "confirm_final_lock": True},
    )
    latest2 = client.get("/api/v1/analytics/ai-summary/latest", headers=ctx["a_h"]).json()
    assert latest2["new_submissions_since"] == 1


def test_13_chain_of_command_password_reset_and_forced_change(env):
    client, _ = env
    ctx = seed_two_admins_and_users(client)

    # 1. Unknown username returns generic 200 (never leaks account existence)
    r_unk = client.post("/api/v1/auth/forgot-password", json={"username": "nonexistent_ghost", "reason": "test"})
    assert r_unk.status_code == 200

    # 2. Field User (u_a1 owned by Admin A) submits reset request
    r_req = client.post(
        "/api/v1/auth/forgot-password",
        json={"username": "u_a1", "reason": "Locked out during field deployment"},
    )
    assert r_req.status_code == 200

    # 3. Formation Admins CANNOT view or resolve reset requests (Super Admin only!)
    r_b_list = client.get("/api/v1/password-reset-requests", headers=ctx["b_h"])
    assert r_b_list.status_code == 403
    r_a_list = client.get("/api/v1/password-reset-requests", headers=ctx["a_h"])
    assert r_a_list.status_code == 403

    # 4. Super Admin sees the User's request and approves -> gets one-time temporary password
    sa_queue_u = client.get("/api/v1/password-reset-requests", headers=ctx["sa_h"]).json()
    assert sa_queue_u["total"] == 1
    req_id = sa_queue_u["items"][0]["id"]
    assert sa_queue_u["items"][0]["requester_role"] == "USER"

    # Admin trying to resolve -> 403
    r_adm_resolve = client.post(
        f"/api/v1/password-reset-requests/{req_id}/resolve",
        headers=ctx["a_h"],
        json={"action": "APPROVE"},
    )
    assert r_adm_resolve.status_code == 403

    r_approve = client.post(
        f"/api/v1/password-reset-requests/{req_id}/resolve",
        headers=ctx["sa_h"],
        json={"action": "APPROVE"},
    )
    assert r_approve.status_code == 200
    temp_pwd = r_approve.json()["temporary_password"]
    assert temp_pwd and len(temp_pwd) >= 8

    # 5. User logs in with temporary password -> must_change_password is True
    r_login = client.post("/api/v1/auth/login", json={"username": "u_a1", "password": temp_pwd})
    assert r_login.status_code == 200
    login_data = r_login.json()
    assert login_data["user"]["must_change_password"] is True

    # 6. User sets new private password -> must_change_password clears to False
    u_headers = {"Authorization": f"Bearer {login_data['access_token']}"}
    r_chg = client.post(
        "/api/v1/auth/change-password",
        headers=u_headers,
        json={"current_password": temp_pwd, "new_password": "NewPrivatePwd@2026!"},
    )
    assert r_chg.status_code == 200
    me = client.get("/api/v1/auth/me", headers=u_headers).json()
    assert me["must_change_password"] is False

    # 7. Admin A submits reset request -> routed to Super Admin
    client.post("/api/v1/auth/forgot-password", json={"username": "adm_a", "reason": "Need HQ reset"})
    sa_queue = client.get(
        "/api/v1/password-reset-requests?target_role=ADMIN", headers=ctx["sa_h"]
    ).json()
    assert sa_queue["total"] == 1
    assert sa_queue["items"][0]["username"] == "adm_a"


def test_14_sub_users_admin_as_user_binary_fields_and_saved_reports(env):
    client, SessionMaker = env
    ctx = seed_two_admins_and_users(client)

    # 1. Super Admin creates a Sub-User under User u_a1 (belonging to Admin A)
    r_sub = client.post(
        "/api/v1/users",
        headers=ctx["sa_h"],
        json={
            "username": "sub_a1",
            "full_name": "Sub-User Alpha",
            "unit_designation": "Detachment 1",
            "password": "Password@123",
            "admin_id": ctx["adm_a"]["id"],
            "parent_user_id": ctx["u_a1"]["id"],
        },
    )
    assert r_sub.status_code == 201
    sub_user = r_sub.json()
    assert sub_user["parent_user_id"] == ctx["u_a1"]["id"]

    # 2. Admin can include themselves via /users?include_self=true and assign units to self + Sub-User
    assignable = client.get("/api/v1/users?include_self=true", headers=ctx["a_h"]).json()["items"]
    assert any(u["id"] == ctx["adm_a"]["id"] and u.get("is_self") for u in assignable)
    assert any(u["id"] == sub_user["id"] and u.get("parent_user_id") == ctx["u_a1"]["id"] for u in assignable)

    # 3. Super Admin adds a custom Binary Choice field and publishes template
    tmpl = client.get(f"/api/v1/form-templates/{ctx['tmpl_id']}", headers=ctx["sa_h"]).json()
    schema = tmpl["draft_schema_json"]
    schema["sections"][0]["fields"].append(
        {
            "id": "field_recommended_bin",
            "label": "Recommended for Induction",
            "field_type": "binary",
            "required": True,
            "options": ["Recommended", "Not Recommended"],
        }
    )
    assert (
        client.patch(
            f"/api/v1/form-templates/{ctx['tmpl_id']}",
            headers=ctx["sa_h"],
            json={"draft_schema_json": schema},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/form-templates/{ctx['tmpl_id']}/publish",
            headers=ctx["sa_h"],
            json={"change_notes": "Added binary field"},
        ).status_code
        == 200
    )

    # 4. Admin creates a 2-unit distribution: Unit 1 -> Admin self, Unit 2 -> Sub-User
    dist = client.post(
        "/api/v1/distributions",
        headers=ctx["a_h"],
        json={
            "distribution_name": "Admin & Sub-User Test",
            "equipment_name": "Tactical Set",
            "equipment_category_id": ctx["cat_a"]["id"],
            "total_quantity": 2,
            "template_id": ctx["tmpl_id"],
            "distribution_date": str(date.today()),
            "custom_items": [
                {"sequence": 1, "assigned_user_id": ctx["adm_a"]["id"]},
                {"sequence": 2, "assigned_user_id": sub_user["id"]},
            ],
        },
    ).json()
    admin_form_id = dist["items"][0]["feedback_form_id"]
    sub_form_id = dist["items"][1]["feedback_form_id"]

    # Admin sees their own assigned form in /my-forms and submits it with the binary choice
    adm_forms = client.get("/api/v1/my-forms", headers=ctx["a_h"]).json()["items"]
    assert any(f["feedback_form_id"] == admin_form_id for f in adm_forms)

    payload = valid_seven_section_payload()
    payload["sections"]["basic_details"]["field_recommended_bin"] = "Recommended"
    assert (
        client.post(
            f"/api/v1/feedback-forms/{admin_form_id}/submit",
            headers=ctx["a_h"],
            json={"response_json": payload, "confirm_final_lock": True},
        ).status_code
        == 201
    )

    # Sub-User logs in, submits their form, and Parent User sees Sub-User progress on /dashboard/user
    sub_h = login_headers(client, "sub_a1", "Password@123")
    assert (
        client.post(
            f"/api/v1/feedback-forms/{sub_form_id}/submit",
            headers=sub_h,
            json={"response_json": payload, "confirm_final_lock": True},
        ).status_code
        == 201
    )

    u_a1_h = login_headers(client, "u_a1", "Password@123")
    parent_dash = client.get("/api/v1/dashboard/user", headers=u_a1_h).json()
    assert len(parent_dash["sub_users"]) == 1
    assert parent_dash["sub_users"][0]["submitted_forms"] == 1
    assert parent_dash["sub_users"][0]["completion_percentage"] == 100.0

    # 5. Saved AI Reports log & single-report fetch for Super Admin
    with SessionMaker() as db:
        sub1 = db.query(FeedbackSubmission).first()
        rec = AISummaryRecord(
            admin_scope_id=None,
            generated_by_id=ctx["sa_id"] if "sa_id" in ctx else sub1.submitted_by,
            covered_until_at=sub1.submitted_at,
            submissions_analyzed=2,
            equipment_covered_json=["Tactical Set"],
            average_ratings_json={"Overall": 5.0},
            summary_json={"executive_overview": "Saved report check."},
            elapsed_seconds=1,
        )
        db.add(rec)
        db.commit()
        rec_id = rec.id

    rep_list = client.get("/api/v1/analytics/ai-summary/reports", headers=ctx["sa_h"]).json()["items"]
    assert any(r["summary_id"] == rec_id for r in rep_list)
    rep_one = client.get(f"/api/v1/analytics/ai-summary/reports/{rec_id}", headers=ctx["sa_h"]).json()
    assert rep_one["summary"]["executive_overview"] == "Saved report check."
