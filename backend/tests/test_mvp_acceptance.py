import os
from datetime import date
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

# Force isolated in-memory test database before importing app modules
os.environ["SEED_DEMO_DATA"] = "false"

from app.core.database import Base, get_db
from app.core.deps import _auth_attempts
from app.main import app
from app.seed import initialize_database_seed


@pytest.fixture()
def client():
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
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=test_engine)


def auth_header(client: TestClient, username: str, password: str) -> dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert res.status_code == 200, res.text
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def build_valid_seven_section_response() -> dict:
    return {
        "sections": {
            "basic_details": {
                "receipt_month_year": "2026-10",
                "eqpt_qty_exploited": 10,
                "terrain_climate_conditions": "High Altitude / Extreme Cold",
            },
            "present_serviceability": {
                "text": "Fully operational across 250 hours of field trials."
            },
            "ccor_comparison_matrix": {
                "cells": {
                    "ccor_range_accuracy": {
                        "col_existing_eqpt": "10 km",
                        "col_new_eqpt": "18 km",
                        "col_remarks": "Verified",
                    },
                    "ccor_mobility_weight": {
                        "col_existing_eqpt": "8 kg",
                        "col_new_eqpt": "5 kg",
                        "col_remarks": "Lighter",
                    },
                    "ccor_power_endurance": {
                        "col_existing_eqpt": "8 hrs",
                        "col_new_eqpt": "16 hrs",
                        "col_remarks": "Good",
                    },
                    "ccor_ruggedness": {
                        "col_existing_eqpt": "IP65",
                        "col_new_eqpt": "IP67",
                        "col_remarks": "Passed",
                    },
                }
            },
            "major_advantages": {"text": "Superior cold-weather endurance and signal clarity."},
            "major_disadvantages": {"text": "Carry harness clip requires reinforcement."},
            "improvement_recommendations": {
                "cells": {
                    "imp_hardware": {
                        "col_deficiency": "Harness clip",
                        "col_proposed_mod": "Forged alloy clip",
                        "col_priority": "High",
                    },
                    "imp_interface": {
                        "col_deficiency": "Night dimmer step",
                        "col_proposed_mod": "Finer PWM dimming",
                        "col_priority": "Low",
                    },
                    "imp_sustainment": {
                        "col_deficiency": "Spare fuse pouch",
                        "col_proposed_mod": "Integrated cap holder",
                        "col_priority": "Moderate",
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


def test_end_to_end_rbac_isolation_100_items_versioning_and_immutability(client: TestClient):
    # 1. Super Admin Login & Token Rotation
    sa_login = client.post(
        "/api/v1/auth/login",
        json={"username": "superadmin", "password": "SuperAdmin@2026!"},
    )
    assert sa_login.status_code == 200
    refresh_tok = sa_login.json()["refresh_token"]
    rotated = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_tok})
    assert rotated.status_code == 200
    sa_headers = {"Authorization": f"Bearer {rotated.json()['access_token']}"}

    # 2. Super Admin creates Admin A and Admin B
    adm_a_res = client.post(
        "/api/v1/admins",
        headers=sa_headers,
        json={
            "username": "admin_alpha",
            "full_name": "Col Alpha",
            "unit_designation": "Alpha Formation",
            "password": "Password@123",
        },
    )
    assert adm_a_res.status_code == 201
    admin_a_id = adm_a_res.json()["id"]

    adm_b_res = client.post(
        "/api/v1/admins",
        headers=sa_headers,
        json={
            "username": "admin_bravo",
            "full_name": "Col Bravo",
            "unit_designation": "Bravo Formation",
            "password": "Password@123",
        },
    )
    assert adm_b_res.status_code == 201

    adm_a_headers = auth_header(client, "admin_alpha", "Password@123")
    adm_b_headers = auth_header(client, "admin_bravo", "Password@123")

    # RBAC check: Admin cannot access Super Admin endpoints
    assert client.get("/api/v1/admins", headers=adm_a_headers).status_code == 403
    assert (
        client.post(
            "/api/v1/form-templates",
            headers=adm_a_headers,
            json={"name": "Unauthorized Template"},
        ).status_code
        == 403
    )

    # 3. Admin A & Admin B create isolated Categories and Users
    cat_a = client.post(
        "/api/v1/categories",
        headers=adm_a_headers,
        json={"name": "Signals Radio Systems", "description": "Alpha category"},
    ).json()
    cat_b = client.post(
        "/api/v1/categories",
        headers=adm_b_headers,
        json={"name": "Armoured Sight Systems", "description": "Bravo category"},
    ).json()

    user_a1 = client.post(
        "/api/v1/users",
        headers=adm_a_headers,
        json={"username": "user_a1", "full_name": "Maj Alpha One", "password": "Password@123"},
    ).json()
    user_a2 = client.post(
        "/api/v1/users",
        headers=adm_a_headers,
        json={"username": "user_a2", "full_name": "Capt Alpha Two", "password": "Password@123"},
    ).json()
    user_b1 = client.post(
        "/api/v1/users",
        headers=adm_b_headers,
        json={"username": "user_b1", "full_name": "Maj Bravo One", "password": "Password@123"},
    ).json()

    # Isolation Check: Admin A cannot see or edit Admin B's user or category
    a_users = client.get("/api/v1/users", headers=adm_a_headers).json()["items"]
    assert {u["username"] for u in a_users} == {"user_a1", "user_a2"}
    assert client.get(f"/api/v1/users/{user_b1['id']}", headers=adm_a_headers).status_code == 404
    assert (
        client.patch(
            f"/api/v1/categories/{cat_b['id']}",
            headers=adm_a_headers,
            json={"name": "Hijack"},
        ).status_code
        == 404
    )

    # 4. Fetch default published v1 template & create a 100-item distribution (PRD §8.2 & §17)
    templates = client.get("/api/v1/form-templates?active_only=true", headers=adm_a_headers).json()["items"]
    tmpl_id = templates[0]["id"]
    assert templates[0]["current_version_number"] == 1

    # Cross-admin user assignment attempt must fail
    cross_attempt = client.post(
        "/api/v1/distributions",
        headers=adm_a_headers,
        json={
            "distribution_name": "Illegal Cross Assignment",
            "equipment_name": "Test Eqpt",
            "equipment_category_id": cat_a["id"],
            "total_quantity": 5,
            "template_id": tmpl_id,
            "distribution_date": str(date.today()),
            "default_user_id": user_b1["id"],
        },
    )
    assert cross_attempt.status_code == 400

    # Valid 100-unit distribution by Admin A -> must generate 100 individual forms!
    dist_100 = client.post(
        "/api/v1/distributions",
        headers=adm_a_headers,
        json={
            "distribution_name": "100-Unit Tactical Radio Distribution",
            "equipment_name": "Tactical VHF Set",
            "equipment_category_id": cat_a["id"],
            "total_quantity": 100,
            "template_id": tmpl_id,
            "identifier_prefix": "VHF100",
            "distribution_date": str(date.today()),
            "allocations": [
                {"user_id": user_a1["id"], "start_sequence": 1, "end_sequence": 60},
                {"user_id": user_a2["id"], "start_sequence": 61, "end_sequence": 100},
            ],
        },
    )
    assert dist_100.status_code == 201, dist_100.text
    dist_100_data = dist_100.json()
    assert dist_100_data["total_quantity"] == 100
    assert dist_100_data["total_generated_forms"] == 100
    assert len(dist_100_data["items"]) == 100
    assert dist_100_data["template_version_number"] == 1

    # Bulk Reassignment: move items 51..60 from user_a1 to user_a2
    reass = client.post(
        f"/api/v1/distributions/{dist_100_data['id']}/bulk-assign",
        headers=adm_a_headers,
        json={"user_id": user_a2["id"], "start_sequence": 51, "end_sequence": 60},
    )
    assert reass.status_code == 200
    assert reass.json()["reassigned_count"] == 10

    # 5. Template Versioning + Adding Extra Sections (Sections 8 & 9) Test
    tmpl_detail = client.get(f"/api/v1/form-templates/{tmpl_id}", headers=sa_headers).json()
    modified_schema = tmpl_detail["draft_schema_json"]
    modified_schema["sections"][1]["title"] = "Updated Serviceability State (v2)"
    modified_schema["sections"].append(
        {
            "id": "custom_sec_logistics",
            "section_number": 8,
            "kind": "LONG_TEXT",
            "is_core": False,
            "title": "Logistics & Ammunition Compatibility",
            "description": "Custom added section 8",
            "required": True,
            "placeholder": "Enter logistics notes",
            "max_length": 4000,
            "fields": [],
            "row_header_label": "Parameter",
            "rows": [],
            "columns": [],
            "parameters": [],
        }
    )

    upd = client.patch(
        f"/api/v1/form-templates/{tmpl_id}",
        headers=sa_headers,
        json={"draft_schema_json": modified_schema},
    )
    assert upd.status_code == 200
    assert len(upd.json()["draft_schema_json"]["sections"]) == 8

    pub_v2 = client.post(
        f"/api/v1/form-templates/{tmpl_id}/publish",
        headers=sa_headers,
        json={"change_notes": "Version 2 with updated section title"},
    )
    assert pub_v2.status_code == 200
    assert pub_v2.json()["version_number"] == 2

    # Existing dist_100 MUST still retain v1!
    dist_100_reload = client.get(
        f"/api/v1/distributions/{dist_100_data['id']}", headers=adm_a_headers
    ).json()
    assert dist_100_reload["template_version_number"] == 1

    # New distribution by Admin B uses v2!
    dist_b = client.post(
        "/api/v1/distributions",
        headers=adm_b_headers,
        json={
            "distribution_name": "Bravo Sight Distribution",
            "equipment_name": "Thermal Sight",
            "equipment_category_id": cat_b["id"],
            "total_quantity": 5,
            "template_id": tmpl_id,
            "distribution_date": str(date.today()),
            "default_user_id": user_b1["id"],
        },
    )
    assert dist_b.status_code == 201
    assert dist_b.json()["template_version_number"] == 2

    # Admin A cannot access Admin B's distribution
    assert (
        client.get(f"/api/v1/distributions/{dist_b.json()['id']}", headers=adm_a_headers).status_code
        == 404
    )

    # 6. User Workflow: Assigned Forms, Rating Validation (1-5), Draft, Final Lock & Immutability
    u_a1_headers = auth_header(client, "user_a1", "Password@123")
    u_b1_headers = auth_header(client, "user_b1", "Password@123")

    my_forms_a1 = client.get("/api/v1/my-forms", headers=u_a1_headers).json()["items"]
    assert len(my_forms_a1) == 50  # 60 minus 10 reassigned = 50!

    first_form_id = my_forms_a1[0]["feedback_form_id"]

    # User B1 cannot view User A1's form
    assert client.get(f"/api/v1/feedback-forms/{first_form_id}", headers=u_b1_headers).status_code == 404
    # User cannot access Admin dashboard
    assert client.get("/api/v1/dashboard/admin", headers=u_a1_headers).status_code == 403

    # Rating out-of-range (e.g. 6) must fail validation with 422
    bad_payload = build_valid_seven_section_response()
    bad_payload["sections"]["co_cso_recommendations"]["ratings"]["eval_reliability"] = 6
    bad_sub = client.post(
        f"/api/v1/feedback-forms/{first_form_id}/submit",
        headers=u_a1_headers,
        json={"response_json": bad_payload, "confirm_final_lock": True},
    )
    assert bad_sub.status_code == 422

    # Save Draft -> status becomes IN_PROGRESS
    valid_payload = build_valid_seven_section_response()
    draft_res = client.put(
        f"/api/v1/feedback-forms/{first_form_id}/draft",
        headers=u_a1_headers,
        json={"response_json": valid_payload},
    )
    assert draft_res.status_code == 200
    assert draft_res.json()["status"] == "IN_PROGRESS"

    # Final Submit -> permanently locks form
    sub_res = client.post(
        f"/api/v1/feedback-forms/{first_form_id}/submit",
        headers=u_a1_headers,
        json={"response_json": valid_payload, "confirm_final_lock": True},
    )
    assert sub_res.status_code == 201
    assert sub_res.json()["status"] == "SUBMITTED"
    assert len(sub_res.json()["integrity_checksum"]) == 64

    # Duplicate submit or post-submit draft modification MUST be rejected with 409!
    dup_sub = client.post(
        f"/api/v1/feedback-forms/{first_form_id}/submit",
        headers=u_a1_headers,
        json={"response_json": valid_payload, "confirm_final_lock": True},
    )
    assert dup_sub.status_code == 409

    post_draft = client.put(
        f"/api/v1/feedback-forms/{first_form_id}/draft",
        headers=u_a1_headers,
        json={"response_json": valid_payload},
    )
    assert post_draft.status_code == 409

    # Reassigning an already submitted item #1 alone must fail with 400
    reass_locked = client.post(
        f"/api/v1/distributions/{dist_100_data['id']}/bulk-assign",
        headers=adm_a_headers,
        json={"user_id": user_a2["id"], "start_sequence": 1, "end_sequence": 1},
    )
    assert reass_locked.status_code == 400

    # Verify User B1 on v2 (8 sections) must fill the newly added 8th section!
    b_forms = client.get("/api/v1/my-forms", headers=u_b1_headers).json()["items"]
    b_form_id = b_forms[0]["feedback_form_id"]
    v1_only_payload = build_valid_seven_section_response()
    missing_sec8 = client.post(
        f"/api/v1/feedback-forms/{b_form_id}/submit",
        headers=u_b1_headers,
        json={"response_json": v1_only_payload, "confirm_final_lock": True},
    )
    assert missing_sec8.status_code == 422  # Section 8 is mandatory on v2!

    v2_full_payload = build_valid_seven_section_response()
    v2_full_payload["sections"]["custom_sec_logistics"] = {
        "text": "Compatible with existing brigade charging bays."
    }
    ok_sec8 = client.post(
        f"/api/v1/feedback-forms/{b_form_id}/submit",
        headers=u_b1_headers,
        json={"response_json": v2_full_payload, "confirm_final_lock": True},
    )
    assert ok_sec8.status_code == 201

    # 7. Dashboard Accuracy & Role-Scoped Exports
    sa_dash = client.get("/api/v1/dashboard/super-admin", headers=sa_headers).json()["kpis"]
    assert sa_dash["total_admins"] == 2
    assert sa_dash["total_users"] == 3
    assert sa_dash["total_distributions"] == 2
    assert sa_dash["total_equipment_items"] == 105
    assert sa_dash["total_submissions"] == 2
    assert sa_dash["pending_submissions"] == 103

    adm_a_dash = client.get("/api/v1/dashboard/admin", headers=adm_a_headers).json()["kpis"]
    assert adm_a_dash["total_distributions"] == 1
    assert adm_a_dash["total_equipment_distributed"] == 100
    assert adm_a_dash["total_submitted_forms"] == 1
    assert adm_a_dash["pending_forms"] == 99

    adm_b_dash = client.get("/api/v1/dashboard/admin", headers=adm_b_headers).json()["kpis"]
    assert adm_b_dash["total_distributions"] == 1
    assert adm_b_dash["total_equipment_distributed"] == 5
    assert adm_b_dash["total_submitted_forms"] == 1

    # Exports respect role isolation
    csv_b = client.get("/api/v1/submissions/export?format=csv", headers=adm_b_headers)
    assert csv_b.status_code == 200
    assert "VHF100" not in csv_b.text  # Admin B never sees Admin A's equipment in export!

    xlsx_a = client.get("/api/v1/submissions/export?format=xlsx", headers=adm_a_headers)
    assert xlsx_a.status_code == 200
    assert xlsx_a.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
