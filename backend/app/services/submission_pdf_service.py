import io
from datetime import datetime
from typing import Any, Dict, List
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

_OLIVE = colors.HexColor("#3F4A36")
_DARK_OLIVE = colors.HexColor("#242C1F")
_KHAKI_BG = colors.HexColor("#F5F3EC")
_KHAKI_BORDER = colors.HexColor("#D4CFC0")
_INK = colors.HexColor("#1E241B")
_MUTED = colors.HexColor("#5C6356")

_RATING_LABELS = {
    1: "Lowest",
    2: "Low",
    3: "Moderate",
    4: "High",
    5: "Highest",
}


def _fmt_dt(val: Any) -> str:
    if not val:
        return "—"
    if isinstance(val, datetime):
        return val.strftime("%d %b %Y, %I:%M %p")
    try:
        dt = datetime.fromisoformat(str(val).replace("Z", "+00:00"))
        return dt.strftime("%d %b %Y, %I:%M %p")
    except Exception:
        return str(val)


def _safe(val: Any) -> str:
    if val is None or val == "":
        return "—"
    return escape(str(val)).replace("\n", "<br/>")


def _draw_footer(canvas, doc) -> None:
    canvas.saveState()
    canvas.setStrokeColor(_KHAKI_BORDER)
    canvas.setLineWidth(0.5)
    canvas.line(15 * mm, 13 * mm, A4[0] - 15 * mm, 13 * mm)
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(_MUTED)
    canvas.drawString(15 * mm, 8.5 * mm, "CONFIDENTIAL • PARAKH (HQ Central Command) • Offline Equipment Evaluation Record")
    canvas.drawRightString(A4[0] - 15 * mm, 8.5 * mm, f"Page {doc.page}")
    canvas.restoreState()


def generate_submission_pdf(detail: Dict[str, Any]) -> bytes:
    """Renders a clean, official A4 PDF dossier for a submitted (or drafted) equipment feedback form."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"PARAKH Submission - {detail.get('equipment', {}).get('equipment_identifier', '')}",
    )

    styles = getSampleStyleSheet()
    st_title = ParagraphStyle("ParakhTitle", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=14, leading=18, textColor=colors.white)
    st_sub = ParagraphStyle("ParakhSub", parent=styles["Normal"], fontName="Helvetica", fontSize=8.5, leading=12, textColor=colors.HexColor("#E4E2D8"))
    st_sec = ParagraphStyle("SecHead", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=11, leading=14, textColor=_OLIVE, spaceBefore=4, spaceAfter=2)
    st_sec_desc = ParagraphStyle("SecDesc", parent=styles["Normal"], fontName="Helvetica", fontSize=8, leading=11, textColor=_MUTED, spaceAfter=5)
    st_label = ParagraphStyle("FldLabel", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8.5, leading=11, textColor=_OLIVE)
    st_val = ParagraphStyle("FldVal", parent=styles["Normal"], fontName="Helvetica", fontSize=9.2, leading=13, textColor=_INK)
    st_th = ParagraphStyle("TblHead", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=8.5, leading=11, textColor=_DARK_OLIVE)
    st_td = ParagraphStyle("TblCell", parent=styles["Normal"], fontName="Helvetica", fontSize=8.5, leading=11.5, textColor=_INK)

    story: List[Any] = []
    usable_w = A4[0] - 30 * mm

    eq = detail.get("equipment") or {}
    dist = detail.get("distribution") or {}
    assigned = detail.get("assigned_user") or {}
    sub = detail.get("submission") or {}
    tmpl_ver = detail.get("template_version") or {}
    schema = tmpl_ver.get("schema_json") or {}
    sections_data = (
        (sub.get("response_json") or {}).get("sections")
        if sub
        else (detail.get("draft_response_json") or {}).get("sections")
    ) or {}

    approval_raw = sub.get("approval_status") or ("DRAFT" if not sub else "PENDING_APPROVAL")
    approval_label = (
        "APPROVED & LOCKED"
        if approval_raw == "APPROVED"
        else "PENDING ADMIN APPROVAL"
        if approval_raw == "PENDING_APPROVAL"
        else str(approval_raw)
    )

    # Top Regimental Header Band
    header_tbl = Table(
        [
            [
                Paragraph("PARAKH — Equipment Exploitation Feedback Record", st_title),
            ],
            [
                Paragraph(
                    f"HQ Central Command • Portal for Assessment, Review &amp; Analysis of Key Hardware • "
                    f"Ref: {_safe(sub.get('submission_reference') or detail.get('form_reference'))}",
                    st_sub,
                )
            ],
        ],
        colWidths=[usable_w],
    )
    header_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), _DARK_OLIVE),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (0, 0), 9),
                ("BOTTOMPADDING", (0, 0), (0, 0), 2),
                ("TOPPADDING", (0, 1), (0, 1), 0),
                ("BOTTOMPADDING", (0, 1), (0, 1), 9),
            ]
        )
    )
    story.append(header_tbl)
    story.append(Spacer(1, 5 * mm))

    # Metadata Summary Grid
    meta_rows = [
        [
            Paragraph("Equipment Name", st_label),
            Paragraph(_safe(eq.get("equipment_name")), st_val),
            Paragraph("Equipment Identifier", st_label),
            Paragraph(_safe(eq.get("equipment_identifier")), st_val),
        ],
        [
            Paragraph("Equipment Class", st_label),
            Paragraph(_safe(eq.get("category_name")), st_val),
            Paragraph("Distribution Ref", st_label),
            Paragraph(_safe(dist.get("reference_code")), st_val),
        ],
        [
            Paragraph("Submitted By", st_label),
            Paragraph(
                f"{_safe(assigned.get('full_name'))} ({_safe(assigned.get('unit_designation') or assigned.get('username'))})",
                st_val,
            ),
            Paragraph("Submitted On", st_label),
            Paragraph(_fmt_dt(sub.get("submitted_at")), st_val),
        ],
        [
            Paragraph("Approval Status", st_label),
            Paragraph(f"<b>{escape(approval_label)}</b>", st_val),
            Paragraph("Reviewed By", st_label),
            Paragraph(_safe(sub.get("reviewed_by_name")), st_val),
        ],
    ]
    if sub.get("review_remarks"):
        meta_rows.append(
            [
                Paragraph("Admin Remarks", st_label),
                Paragraph(_safe(sub.get("review_remarks")), st_val),
                Paragraph("", st_label),
                Paragraph("", st_val),
            ]
        )

    meta_tbl = Table(meta_rows, colWidths=[32 * mm, 58 * mm, 32 * mm, 58 * mm])
    meta_style = [
        ("BACKGROUND", (0, 0), (-1, -1), _KHAKI_BG),
        ("BOX", (0, 0), (-1, -1), 0.6, _KHAKI_BORDER),
        ("INNERGRID", (0, 0), (-1, -1), 0.35, _KHAKI_BORDER),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
    ]
    if sub.get("review_remarks"):
        meta_style.append(("SPAN", (1, len(meta_rows) - 1), (3, len(meta_rows) - 1)))
    meta_tbl.setStyle(TableStyle(meta_style))
    story.append(meta_tbl)
    story.append(Spacer(1, 6 * mm))

    # Render All Form Sections
    for idx, sec in enumerate(schema.get("sections") or []):
        sec_num = str(sec.get("section_number") or (idx + 1)).zfill(2)
        sec_title = sec.get("title") or f"Section {sec_num}"
        sec_state = sections_data.get(sec.get("id")) or {}
        kind = sec.get("kind")

        story.append(Paragraph(f"{sec_num}. {escape(sec_title)}", st_sec))
        if sec.get("description"):
            story.append(Paragraph(escape(sec["description"]), st_sec_desc))

        if kind == "FIELD_GROUP":
            fields = sec.get("fields") or []
            rows: List[List[Any]] = []
            for fld in fields:
                val = sec_state.get(fld["id"]) if isinstance(sec_state, dict) else ""
                rows.append([Paragraph(_safe(fld.get("label")), st_label), Paragraph(_safe(val), st_val)])
            if rows:
                t = Table(rows, colWidths=[62 * mm, usable_w - 62 * mm])
                t.setStyle(
                    TableStyle(
                        [
                            ("LINEBELOW", (0, 0), (-1, -1), 0.35, _KHAKI_BORDER),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("LEFTPADDING", (0, 0), (-1, -1), 4),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                            ("TOPPADDING", (0, 0), (-1, -1), 4),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                        ]
                    )
                )
                story.append(t)

        elif kind == "LONG_TEXT":
            txt = sec_state if isinstance(sec_state, str) else (sec_state.get("text") if isinstance(sec_state, dict) else "")
            box = Table([[Paragraph(_safe(txt), st_val)]], colWidths=[usable_w])
            box.setStyle(
                TableStyle(
                    [
                        ("LINEBEFORE", (0, 0), (0, -1), 2.2, _OLIVE),
                        ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#FAF9F5")),
                        ("LEFTPADDING", (0, 0), (-1, -1), 8),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(box)

        elif kind == "DYNAMIC_TABLE":
            cells = sec_state.get("cells") if isinstance(sec_state, dict) else {}
            cells = cells if isinstance(cells, dict) else {}
            fixed_rows = sec.get("rows") or []
            cols = sec.get("columns") or []
            row_hdr = (sec.get("row_header_label") or "Parameter").strip()

            if fixed_rows:
                header_cells = [Paragraph(_safe(row_hdr), st_th)] + [Paragraph(_safe(c.get("header")), st_th) for c in cols]
                tbl_rows = [header_cells]
                for r in fixed_rows:
                    rc = cells.get(r["id"]) or {}
                    row_vals = [Paragraph(_safe(r.get("label")), st_th)] + [
                        Paragraph(_safe(rc.get(c["id"])), st_td) for c in cols
                    ]
                    tbl_rows.append(row_vals)
                col_count = len(header_cells)
                col_w = [44 * mm] + [(usable_w - 44 * mm) / max(1, col_count - 1)] * max(0, col_count - 1)
            else:
                open_cols = ([{"id": "__row_label__", "header": row_hdr}] if row_hdr else []) + cols
                header_cells = [Paragraph(_safe(c.get("header")), st_th) for c in open_cols]
                tbl_rows = [header_cells]
                for row_id, rc in cells.items():
                    if not isinstance(rc, dict):
                        continue
                    tbl_rows.append([Paragraph(_safe(rc.get(c["id"])), st_td) for c in open_cols])
                if len(tbl_rows) == 1:
                    tbl_rows.append([Paragraph("—", st_td) for _ in open_cols])
                col_w = [usable_w / max(1, len(open_cols))] * len(open_cols)

            t = Table(tbl_rows, colWidths=col_w, repeatRows=1)
            t.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), _KHAKI_BG),
                        ("BOX", (0, 0), (-1, -1), 0.5, _KHAKI_BORDER),
                        ("INNERGRID", (0, 0), (-1, -1), 0.35, _KHAKI_BORDER),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 5),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                        ("TOPPADDING", (0, 0), (-1, -1), 4),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ]
                )
            )
            story.append(t)

        elif kind in ("RATING_MATRIX", "RATING_SCALE"):
            ratings = sec_state.get("ratings") if isinstance(sec_state, dict) else {}
            ratings = ratings if isinstance(ratings, dict) else {}
            params = sec.get("parameters") or sec.get("rating_parameters") or []
            tbl_rows = [[Paragraph("Assessment Parameter", st_th), Paragraph("Rating (1–5)", st_th)]]
            for p in params:
                raw_score = ratings.get(p["id"])
                try:
                    score_int = int(raw_score) if raw_score is not None else 0
                except (TypeError, ValueError):
                    score_int = 0
                score_str = f"{score_int} / 5" if score_int else "—"
                tbl_rows.append([Paragraph(_safe(p.get("label")), st_td), Paragraph(f"<b>{score_str}</b>", st_td)])

            t = Table(tbl_rows, colWidths=[usable_w - 34 * mm, 34 * mm], repeatRows=1)
            t.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), _KHAKI_BG),
                        ("BOX", (0, 0), (-1, -1), 0.5, _KHAKI_BORDER),
                        ("INNERGRID", (0, 0), (-1, -1), 0.35, _KHAKI_BORDER),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("LEFTPADDING", (0, 0), (-1, -1), 6),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
                    ]
                )
            )
            story.append(t)

        story.append(Spacer(1, 3.5 * mm))
        if idx < len(schema.get("sections") or []) - 1:
            story.append(HRFlowable(width="100%", thickness=0.4, color=_KHAKI_BORDER, spaceAfter=3.5 * mm))

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buf.getvalue()
