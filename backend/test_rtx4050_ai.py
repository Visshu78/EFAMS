"""
Standalone RTX 4050 (6 GB VRAM) Verification & Benchmark Script:
1. Verifies PyTorch CUDA on NVIDIA RTX 4050 + downloads/loads Gemma 3 4B (4-bit NF4).
2. Generates a real pre-printed 7-section FD FMN Form PDF with blue-ink handwritten entries
   and shaded 1-5 rating boxes, then runs OpenCV Fiducial Alignment + OMR + Gemma 3 OCR
   (ignoring pre-printed headings and extracting ONLY handwritten answers into JSON).
3. Runs Multi-Submission AI Executive Summary Generation on seeded database submissions.
"""

import json
import time
import torch

from app.core.database import SessionLocal
from app.core.deps import PrincipalContext
from app.models.entities import User, UserRole
from app.services.ai_engine_service import (
    extract_handwritten_scan_to_sections,
    gemma_runtime,
    generate_ai_feedback_summary,
)
from app.services.form_builder_service import build_default_seven_section_schema
from app.services.printable_form_service import generate_synthetic_handwritten_scan


def main() -> None:
    print("=" * 72)
    print("EFAMS LOCAL GPU PROTOTYPE TEST — GEMMA 3 (4B, 4-BIT) + OPENCV")
    print("=" * 72)
    print(f"CUDA Available : {torch.cuda.is_available()}")
    if torch.cuda.is_available():
        print(f"GPU Device     : {torch.cuda.get_device_name(0)}")
        total_vram = torch.cuda.get_device_properties(0).total_memory / (1024 ** 2)
        print(f"Total VRAM     : {total_vram:.0f} MB")

    # 1. Build a pre-printed 7-section form and fill handwritten answers onto it
    schema = build_default_seven_section_schema()
    meta = {
        "form_reference": "FBF-TEST-001",
        "equipment_name": "Manpack Tactical SDR Mk-II",
        "equipment_identifier": "SDR-MK2-001",
        "version_number": "1",
    }
    ground_truth = {
        "sections": {
            "basic_details": {
                "receipt_month_year": "2026-09",
                "eqpt_qty_exploited": "12",
                "terrain_climate_conditions": "High Altitude / Extreme Cold",
            },
            "present_serviceability": {
                "text": "Fully serviceable after 300 hours in high altitude sector."
            },
            "ccor_comparison_matrix": {
                "cells": {
                    "ccor_range_accuracy": {
                        "col_existing_eqpt": "12 km LOS",
                        "col_new_eqpt": "21 km LOS",
                        "col_remarks": "Exceeds CCOR",
                    },
                    "ccor_mobility_weight": {
                        "col_existing_eqpt": "7.8 kg",
                        "col_new_eqpt": "4.9 kg",
                        "col_remarks": "Lighter load",
                    },
                    "ccor_power_endurance": {
                        "col_existing_eqpt": "8 hrs",
                        "col_new_eqpt": "16 hrs",
                        "col_remarks": "Verified",
                    },
                    "ccor_ruggedness": {
                        "col_existing_eqpt": "IP65",
                        "col_new_eqpt": "IP67",
                        "col_remarks": "Passed snow test",
                    },
                }
            },
            "major_advantages": {
                "text": "Fast frequency hopping sync and 37 percent lighter manpack."
            },
            "major_disadvantages": {
                "text": "Battery release latch stiff below minus 10 degrees."
            },
            "improvement_recommendations": {
                "cells": {
                    "imp_hardware": {
                        "col_deficiency": "Stiff battery latch",
                        "col_proposed_mod": "Enlarge steel cam lever",
                        "col_priority": "High",
                    },
                    "imp_interface": {
                        "col_deficiency": "Snow glare on screen",
                        "col_proposed_mod": "Add amber contrast mode",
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

    scan_pdf_bytes = generate_synthetic_handwritten_scan(schema, meta, ground_truth)
    sample_out_path = "sample_handwritten_form_scan.pdf"
    with open(sample_out_path, "wb") as f:
        f.write(scan_pdf_bytes)
    print(f"\n[1/3] Saved synthetic pre-printed + handwritten scan -> {sample_out_path} ({len(scan_pdf_bytes)//1024} KB)")

    # 2. Run OpenCV Zone Cropping + OMR + Gemma 3 4B Handwritten Extraction
    print("\n[2/3] Running OpenCV Answer-Zone Cropping + Gemma 3 (4B) Extraction on GPU...")
    ocr_result = extract_handwritten_scan_to_sections(
        schema_json=schema,
        meta=meta,
        file_bytes=scan_pdf_bytes,
        filename=sample_out_path,
    )
    print(f"Alignment Mode : {ocr_result['alignment_mode']}")
    print(f"OCR Time       : {ocr_result['elapsed_seconds']} sec")
    print(f"GPU Status     : {ocr_result['gpu_status']}")
    print("\nExtracted Structured Sections JSON (Pre-Printed Headings Ignored):")
    print(json.dumps(ocr_result["sections"], indent=2))

    # 3. Run Multi-Submission AI Summary Generation on Seeded Database
    print("\n[3/3] Running Gemma 3 (4B) Multi-Submission AI Executive Summary...")
    with SessionLocal() as db:
        sa = db.query(User).filter(User.role == UserRole.SUPER_ADMIN.value).first()
        if sa:
            ctx = PrincipalContext(
                user_id=sa.id,
                username=sa.username,
                full_name=sa.full_name,
                role=UserRole.SUPER_ADMIN,
                admin_scope_id=None,
                session_id="bench",
            )
            sum_res = generate_ai_feedback_summary(db, ctx)
            print(f"Submissions Analyzed : {sum_res['submissions_analyzed']}")
            print(f"Summary Time         : {sum_res['elapsed_seconds']} sec")
            print("AI Executive Summary Output:")
            print(json.dumps(sum_res["summary"], indent=2))

    # Verify clean VRAM unload
    gemma_runtime.unload()
    print(f"\nAfter Unload GPU Status: {gemma_runtime.status()}")
    print("=" * 72)


if __name__ == "__main__":
    main()
