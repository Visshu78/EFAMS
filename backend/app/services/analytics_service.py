import csv
import io
from collections import defaultdict
from datetime import date, datetime, timezone
from typing import Any, Optional
from fastapi import HTTPException, status
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.deps import PrincipalContext
from app.models.entities import (
    Distribution,
    DistributionStatus,
    EquipmentCategory,
    EquipmentItem,
    FeedbackForm,
    FeedbackFormStatus,
    FeedbackSubmission,
    FormTemplate,
    FormTemplateVersion,
    User,
    UserRole,
)
from app.services.submission_service import list_feedback_records


# =========================================================
# SUPER ADMIN DASHBOARD & ANALYTICS (PRD §4.1 & §11.1)
# =========================================================

def resolve_user_group_ids(db: Session, user_id: Optional[str]) -> Optional[list[str]]:
    """Returns [user_id] plus all Sub-Users whose parent_user_id == user_id (hierarchical roll-up)."""
    if not user_id:
        return None
    sub_ids = list(
        db.scalars(select(User.id).where(User.parent_user_id == user_id)).all()
    )
    return [user_id, *sub_ids]


def _build_formation_user_groups(
    db: Session,
    admin_id: Optional[str] = None,
) -> list[dict[str, Any]]:
    """
    Returns top-level Formation Users (parent_user_id IS NULL) with rolled-up counts
    covering each Formation User + all of their Sub-Users.
    """
    u_stmt = select(User).where(
        User.role == UserRole.USER.value,
        User.parent_user_id.is_(None),
        User.is_active.is_(True),
    )
    if admin_id:
        u_stmt = u_stmt.where(
            (User.created_by_admin_id == admin_id) | (User.created_by_admin_id.is_(None))
        )
    parents = db.scalars(u_stmt.order_by(User.full_name.asc())).all()
    groups: list[dict[str, Any]] = []
    for p in parents:
        sub_ids = list(db.scalars(select(User.id).where(User.parent_user_id == p.id)).all())
        group_ids = [p.id, *sub_ids]
        tot_stmt = select(func.count(FeedbackForm.id)).where(FeedbackForm.assigned_user_id.in_(group_ids))
        sub_stmt = select(func.count(FeedbackForm.id)).where(
            FeedbackForm.assigned_user_id.in_(group_ids),
            FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
        )
        if admin_id:
            tot_stmt = tot_stmt.where(FeedbackForm.admin_id == admin_id)
            sub_stmt = sub_stmt.where(FeedbackForm.admin_id == admin_id)
        tot = int(db.scalar(tot_stmt) or 0)
        sub_cnt = int(db.scalar(sub_stmt) or 0)
        groups.append(
            {
                "user_id": p.id,
                "full_name": p.full_name,
                "username": p.username,
                "unit_designation": p.unit_designation or "",
                "sub_users_count": len(sub_ids),
                "assigned_count": tot,
                "submitted_count": sub_cnt,
                "pending_count": max(0, tot - sub_cnt),
                "completion_percentage": round((sub_cnt / tot) * 100, 1) if tot > 0 else 0.0,
            }
        )
    return groups


def _compute_rating_and_equipment_charts(
    db: Session,
    admin_id: Optional[str] = None,
    user_group_ids: Optional[list[str]] = None,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Computes equipment-wise average 1-5 rating profiles and submitted vs pending stats."""
    sub_stmt = (
        select(FeedbackSubmission.response_json, Distribution.equipment_name)
        .join(Distribution, FeedbackSubmission.distribution_id == Distribution.id)
    )
    if admin_id:
        sub_stmt = sub_stmt.where(FeedbackSubmission.admin_id == admin_id)
    if user_group_ids:
        sub_stmt = sub_stmt.where(FeedbackSubmission.submitted_by.in_(user_group_ids))
    rating_totals: dict[str, list[float]] = {}
    eq_rating_totals: dict[str, dict[str, list[float]]] = {}
    eq_sub_counts: dict[str, int] = {}

    for resp_json, eq_name in db.execute(sub_stmt).all():
        secs = (resp_json or {}).get("sections", {})
        if not isinstance(secs, dict):
            continue
        found_any = False
        for sdata in secs.values():
            if isinstance(sdata, dict) and isinstance(sdata.get("ratings"), dict):
                for rk, rv in sdata["ratings"].items():
                    try:
                        fval = float(rv)
                        if 1.0 <= fval <= 5.0:
                            rating_totals.setdefault(rk, []).append(fval)
                            eq_rating_totals.setdefault(eq_name, {}).setdefault(rk, []).append(fval)
                            found_any = True
                    except (TypeError, ValueError):
                        continue
        if found_any:
            eq_sub_counts[eq_name] = eq_sub_counts.get(eq_name, 0) + 1

    def _fmt_profile(totals: dict[str, list[float]]) -> list[dict[str, Any]]:
        return [
            {
                "parameter": k.replace("eval_", "").replace("_", " ").title(),
                "average": round(sum(vals) / len(vals), 2),
                "fullMark": 5,
            }
            for k, vals in totals.items()
            if vals
        ]

    rating_profile = _fmt_profile(rating_totals)
    rating_profile_by_equipment = {
        eq_name: {
            "submissions_count": eq_sub_counts.get(eq_name, 0),
            "profile": _fmt_profile(eq_totals),
        }
        for eq_name, eq_totals in sorted(eq_rating_totals.items())
    }

    dist_stmt = select(Distribution)
    if admin_id:
        dist_stmt = dist_stmt.where(Distribution.admin_id == admin_id)
    eq_map: dict[str, dict[str, int]] = {}
    for dist in db.scalars(dist_stmt).all():
        if user_group_ids:
            d_total = (
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.assigned_user_id.in_(user_group_ids),
                    )
                )
                or 0
            )
            if d_total == 0:
                continue
            d_sub = (
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.assigned_user_id.in_(user_group_ids),
                        FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                    )
                )
                or 0
            )
        else:
            d_total = int(dist.total_quantity or 0)
            d_sub = (
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                    )
                )
                or 0
            )
        entry = eq_map.setdefault(dist.equipment_name, {"total": 0, "submitted": 0})
        entry["total"] += int(d_total)
        entry["submitted"] += int(d_sub)

    equipment_stats = [
        {
            "equipment": eq_name,
            "total": vals["total"],
            "submitted": vals["submitted"],
            "pending": max(0, vals["total"] - vals["submitted"]),
            "completion_percentage": round((vals["submitted"] / vals["total"]) * 100, 1)
            if vals["total"] > 0
            else 0.0,
        }
        for eq_name, vals in sorted(eq_map.items(), key=lambda kv: kv[1]["total"], reverse=True)
    ]
    return rating_profile, rating_profile_by_equipment, equipment_stats


def get_super_admin_dashboard(db: Session, user_id: Optional[str] = None) -> dict[str, Any]:
    total_admins = db.scalar(select(func.count(User.id)).where(User.role == UserRole.ADMIN.value)) or 0
    total_users = db.scalar(select(func.count(User.id)).where(User.role == UserRole.USER.value)) or 0
    total_templates = db.scalar(select(func.count(FormTemplate.id))) or 0
    total_distributions = db.scalar(select(func.count(Distribution.id))) or 0
    total_equipment = db.scalar(select(func.count(EquipmentItem.id))) or 0
    total_submissions = db.scalar(select(func.count(FeedbackSubmission.id))) or 0
    pending_submissions = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value)
        )
        or 0
    )
    in_progress_forms = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(FeedbackForm.status == FeedbackFormStatus.IN_PROGRESS.value)
        )
        or 0
    )
    completion_pct = round((total_submissions / total_equipment) * 100, 1) if total_equipment > 0 else 0.0

    # A. Distribution & Submission Trends by Date/Month
    dists = db.scalars(select(Distribution).order_by(Distribution.distribution_date.asc())).all()
    dist_by_period: dict[str, dict[str, Any]] = defaultdict(lambda: {"period": "", "distributions": 0, "equipment_qty": 0})
    for d in dists:
        key = d.distribution_date.strftime("%Y-%m")
        dist_by_period[key]["period"] = key
        dist_by_period[key]["distributions"] += 1
        dist_by_period[key]["equipment_qty"] += d.total_quantity

    subs = db.scalars(select(FeedbackSubmission).order_by(FeedbackSubmission.submitted_at.asc())).all()
    sub_by_day: dict[str, int] = defaultdict(int)
    for s in subs:
        day_key = s.submitted_at.strftime("%Y-%m-%d")
        sub_by_day[day_key] += 1

    # Build a continuous 10-day window so the chart always shows a clear multi-day trend + cumulative curve
    from datetime import timedelta as _td
    anchor_end = max(
        datetime.now(timezone.utc).date(),
        max((s.submitted_at.date() for s in subs), default=datetime.now(timezone.utc).date()),
    )
    anchor_start = anchor_end - _td(days=9)
    running_total = sum(v for k, v in sub_by_day.items() if k < anchor_start.strftime("%Y-%m-%d"))
    submission_trends = []
    for offset_day in range(10):
        cur_d = anchor_start + _td(days=offset_day)
        iso_k = cur_d.strftime("%Y-%m-%d")
        day_cnt = sub_by_day.get(iso_k, 0)
        running_total += day_cnt
        submission_trends.append(
            {
                "date": cur_d.strftime("%d %b"),
                "submissions": day_cnt,
                "cumulative": running_total,
            }
        )

    # B. Admin Performance Comparison
    admins = db.scalars(select(User).where(User.role == UserRole.ADMIN.value).order_by(User.full_name.asc())).all()
    admin_performance = []
    for adm in admins:
        a_dists = db.scalar(select(func.count(Distribution.id)).where(Distribution.admin_id == adm.id)) or 0
        a_eqpt = db.scalar(select(func.count(EquipmentItem.id)).where(EquipmentItem.admin_id == adm.id)) or 0
        a_subs = db.scalar(select(func.count(FeedbackSubmission.id)).where(FeedbackSubmission.admin_id == adm.id)) or 0
        a_users = (
            db.scalar(select(func.count(User.id)).where(User.created_by_admin_id == adm.id)) or 0
        )
        a_pct = round((a_subs / a_eqpt) * 100, 1) if a_eqpt > 0 else 0.0
        a_pend_rows = db.execute(
            select(
                User.full_name,
                Distribution.equipment_name,
                func.count(FeedbackForm.id),
            )
            .select_from(FeedbackForm)
            .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
            .outerjoin(User, FeedbackForm.assigned_user_id == User.id)
            .where(
                FeedbackForm.admin_id == adm.id,
                FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value,
            )
            .group_by(User.full_name, Distribution.equipment_name)
            .order_by(func.count(FeedbackForm.id).desc())
        ).all()
        a_pending_list = [
            {
                "full_name": u_name or "Unassigned",
                "equipment_name": eq_name or "",
                "pending_count": int(cnt or 0),
            }
            for u_name, eq_name, cnt in a_pend_rows
            if int(cnt or 0) > 0
        ]
        admin_performance.append(
            {
                "admin_id": adm.id,
                "admin_name": adm.full_name,
                "unit_designation": adm.unit_designation or "",
                "users_count": a_users,
                "distributions_count": a_dists,
                "equipment_quantity": a_eqpt,
                "submitted_count": a_subs,
                "pending_count": max(0, a_eqpt - a_subs),
                "pending_list": a_pending_list,
                "completion_percentage": a_pct,
            }
        )

    # C. Classification Statistics across Platform
    cat_rows = db.execute(
        select(
            EquipmentCategory.name,
            func.count(EquipmentItem.id).label("total_items"),
        )
        .outerjoin(Distribution, Distribution.equipment_category_id == EquipmentCategory.id)
        .outerjoin(EquipmentItem, EquipmentItem.distribution_id == Distribution.id)
        .group_by(EquipmentCategory.name)
        .order_by(desc("total_items"))
    ).all()

    classification_stats = []
    for cat_name, total_items in cat_rows:
        cat_submitted = (
            db.scalar(
                select(func.count(FeedbackForm.id))
                .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
                .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
                .where(
                    EquipmentCategory.name == cat_name,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        t_int = int(total_items or 0)
        classification_stats.append(
            {
                "classification": cat_name,
                "total_quantity": t_int,
                "submitted": cat_submitted,
                "pending": max(0, t_int - cat_submitted),
                "completion_percentage": round((cat_submitted / t_int) * 100, 1) if t_int > 0 else 0.0,
            }
        )

    # D. Recent Distributions (top 8)
    recent_dist_rows = db.execute(
        select(Distribution, User.full_name, EquipmentCategory.name)
        .join(User, Distribution.admin_id == User.id)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .order_by(Distribution.created_at.desc())
        .limit(8)
    ).all()
    recent_distributions = []
    for dist, adm_name, cat_name in recent_dist_rows:
        d_sub = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.distribution_id == dist.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        d_pend = max(0, dist.total_quantity - d_sub)
        pend_rows = db.execute(
            select(
                User.full_name,
                User.unit_designation,
                func.count(FeedbackForm.id),
            )
            .select_from(FeedbackForm)
            .outerjoin(User, FeedbackForm.assigned_user_id == User.id)
            .where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value,
            )
            .group_by(User.full_name, User.unit_designation)
            .order_by(func.count(FeedbackForm.id).desc())
        ).all()
        pending_users = [
            {
                "full_name": fname or "Unassigned",
                "unit_designation": udesig or "",
                "pending_count": int(pcnt or 0),
            }
            for fname, udesig, pcnt in pend_rows
            if int(pcnt or 0) > 0
        ]
        recent_distributions.append(
            {
                "id": dist.id,
                "reference_code": dist.reference_code,
                "distribution_name": dist.distribution_name,
                "admin_name": adm_name,
                "equipment_name": dist.equipment_name,
                "classification": cat_name,
                "total_quantity": dist.total_quantity,
                "submitted": d_sub,
                "pending": d_pend,
                "pending_users": pending_users,
                "created_at": dist.created_at,
                "status": dist.status,
            }
        )

    # E. Recent Submissions (top 8)
    AdminAlias = User.__table__.alias("adm_u")
    SubUserAlias = User.__table__.alias("sub_u")
    recent_sub_rows = db.execute(
        select(
            FeedbackSubmission,
            Distribution.equipment_name,
            EquipmentItem.equipment_identifier,
            AdminAlias.c.full_name.label("adm_name"),
            SubUserAlias.c.full_name.label("usr_name"),
        )
        .join(Distribution, FeedbackSubmission.distribution_id == Distribution.id)
        .join(EquipmentItem, FeedbackSubmission.equipment_item_id == EquipmentItem.id)
        .join(AdminAlias, FeedbackSubmission.admin_id == AdminAlias.c.id)
        .join(SubUserAlias, FeedbackSubmission.submitted_by == SubUserAlias.c.id)
        .order_by(FeedbackSubmission.submitted_at.desc())
        .limit(8)
    ).all()
    recent_submissions = [
        {
            "id": sub.id,
            "feedback_form_id": sub.feedback_form_id,
            "submission_reference": sub.submission_reference,
            "equipment_name": eq_name,
            "equipment_identifier": eq_ident,
            "admin_name": adm_name,
            "user_name": usr_name,
            "submitted_at": sub.submitted_at,
            "status": "SUBMITTED",
        }
        for sub, eq_name, eq_ident, adm_name, usr_name in recent_sub_rows
    ]

    user_group_ids = resolve_user_group_ids(db, user_id)
    rating_profile, rating_profile_by_equipment, equipment_stats = _compute_rating_and_equipment_charts(
        db, admin_id=None, user_group_ids=user_group_ids
    )
    formation_user_groups = _build_formation_user_groups(db, admin_id=None)

    return {
        "kpis": {
            "total_admins": total_admins,
            "total_users": total_users,
            "total_templates": total_templates,
            "total_distributions": total_distributions,
            "total_equipment_items": total_equipment,
            "total_submissions": total_submissions,
            "pending_submissions": pending_submissions,
            "in_progress_forms": in_progress_forms,
            "completion_percentage": completion_pct,
        },
        "distribution_timeline": list(dist_by_period.values()),
        "submission_breakdown": [
            {"name": "Submitted", "value": total_submissions},
            {"name": "In Progress", "value": in_progress_forms},
            {"name": "Pending", "value": max(0, pending_submissions - in_progress_forms)},
        ],
        "submission_trends": submission_trends,
        "classification_stats": classification_stats,
        "rating_profile": rating_profile,
        "rating_profile_by_equipment": rating_profile_by_equipment,
        "equipment_stats": equipment_stats,
        "formation_user_groups": formation_user_groups,
        "admin_performance": admin_performance,
        "recent_distributions": recent_distributions,
        "recent_submissions": recent_submissions,
    }


# =========================================================
# ADMIN DASHBOARD & ANALYTICS (PRD §4.2 & §11.2)
# =========================================================

def get_admin_dashboard(
    db: Session,
    principal: PrincipalContext,
    user_id: Optional[str] = None,
) -> dict[str, Any]:
    admin_id = principal.user_id
    user_group_ids = resolve_user_group_ids(db, user_id)

    total_distributions = db.scalar(select(func.count(Distribution.id)).where(Distribution.admin_id == admin_id)) or 0
    total_equipment = db.scalar(select(func.count(EquipmentItem.id)).where(EquipmentItem.admin_id == admin_id)) or 0
    total_users = (
        db.scalar(
            select(func.count(User.id)).where(
                User.created_by_admin_id == admin_id, User.role == UserRole.USER.value
            )
        )
        or 0
    )
    total_submitted = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.admin_id == admin_id,
                FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
            )
        )
        or 0
    )
    in_progress = (
        db.scalar(
            select(func.count(FeedbackForm.id)).where(
                FeedbackForm.admin_id == admin_id,
                FeedbackForm.status == FeedbackFormStatus.IN_PROGRESS.value,
            )
        )
        or 0
    )
    pending_forms = max(0, total_equipment - total_submitted)
    completion_pct = round((total_submitted / total_equipment) * 100, 1) if total_equipment > 0 else 0.0

    # A. Distribution-wise Completion
    dist_rows = db.execute(
        select(Distribution, EquipmentCategory.name)
        .join(EquipmentCategory, Distribution.equipment_category_id == EquipmentCategory.id)
        .where(Distribution.admin_id == admin_id)
        .order_by(Distribution.created_at.desc())
    ).all()

    distribution_progress = []
    for dist, cat_name in dist_rows:
        if user_group_ids:
            d_total = int(
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.assigned_user_id.in_(user_group_ids),
                    )
                )
                or 0
            )
            if d_total == 0:
                continue
            d_sub = int(
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.assigned_user_id.in_(user_group_ids),
                        FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                    )
                )
                or 0
            )
        else:
            d_total = int(dist.total_quantity or 0)
            d_sub = int(
                db.scalar(
                    select(func.count(FeedbackForm.id)).where(
                        FeedbackForm.distribution_id == dist.id,
                        FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                    )
                )
                or 0
            )
        d_pend = max(0, d_total - d_sub)

        # Group pending forms by assigned user so Admin can inspect pending evaluators on hover
        pend_rows = db.execute(
            select(
                User.id,
                User.full_name,
                User.username,
                User.unit_designation,
                func.count(FeedbackForm.id),
            )
            .select_from(FeedbackForm)
            .outerjoin(User, FeedbackForm.assigned_user_id == User.id)
            .where(
                FeedbackForm.distribution_id == dist.id,
                FeedbackForm.status != FeedbackFormStatus.SUBMITTED.value,
            )
            .group_by(User.id, User.full_name, User.username, User.unit_designation)
            .order_by(func.count(FeedbackForm.id).desc())
        ).all()
        pending_users = []
        assigned_pending_total = 0
        for uid, fname, uname, udesig, pcnt in pend_rows:
            cnt = int(pcnt or 0)
            if cnt <= 0:
                continue
            assigned_pending_total += cnt
            pending_users.append(
                {
                    "user_id": uid,
                    "full_name": fname or "Unassigned",
                    "username": uname or "",
                    "unit_designation": udesig or "",
                    "pending_count": cnt,
                }
            )
        if d_pend > assigned_pending_total:
            pending_users.append(
                {
                    "user_id": None,
                    "full_name": "Unassigned Units",
                    "username": "",
                    "unit_designation": "",
                    "pending_count": d_pend - assigned_pending_total,
                }
            )

        distribution_progress.append(
            {
                "id": dist.id,
                "reference_code": dist.reference_code,
                "distribution_name": dist.distribution_name,
                "equipment_name": dist.equipment_name,
                "classification": cat_name,
                "total_quantity": d_total,
                "submitted": d_sub,
                "pending": d_pend,
                "pending_users": pending_users,
                "completion_percentage": round((d_sub / d_total) * 100, 1)
                if d_total > 0
                else 0.0,
                "distribution_date": dist.distribution_date,
                "status": dist.status,
            }
        )

    # B. User Performance
    users = db.scalars(
        select(User)
        .where(User.created_by_admin_id == admin_id, User.role == UserRole.USER.value)
        .order_by(User.full_name.asc())
    ).all()
    user_performance = []
    for u in users:
        u_total = db.scalar(select(func.count(FeedbackForm.id)).where(FeedbackForm.assigned_user_id == u.id)) or 0
        u_sub = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.assigned_user_id == u.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        user_performance.append(
            {
                "user_id": u.id,
                "full_name": u.full_name,
                "username": u.username,
                "assigned_count": u_total,
                "submitted_count": u_sub,
                "pending_count": max(0, u_total - u_sub),
                "completion_percentage": round((u_sub / u_total) * 100, 1) if u_total > 0 else 0.0,
            }
        )

    # C. Classification Analytics
    cats = db.scalars(
        select(EquipmentCategory).where(EquipmentCategory.admin_id == admin_id).order_by(EquipmentCategory.name.asc())
    ).all()
    classification_analytics = []
    for cat in cats:
        c_total = (
            db.scalar(
                select(func.count(FeedbackForm.id))
                .join(Distribution, FeedbackForm.distribution_id == Distribution.id)
                .where(Distribution.equipment_category_id == cat.id)
            )
            or 0
        )
        c_sub = (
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
        classification_analytics.append(
            {
                "category_id": cat.id,
                "classification": cat.name,
                "total_quantity": c_total,
                "submitted": c_sub,
                "pending": max(0, c_total - c_sub),
                "completion_percentage": round((c_sub / c_total) * 100, 1) if c_total > 0 else 0.0,
            }
        )

    # D. Recent Submissions for this Admin
    recent_sub_rows = db.execute(
        select(
            FeedbackSubmission,
            Distribution.equipment_name,
            EquipmentItem.equipment_identifier,
            User.full_name,
        )
        .join(Distribution, FeedbackSubmission.distribution_id == Distribution.id)
        .join(EquipmentItem, FeedbackSubmission.equipment_item_id == EquipmentItem.id)
        .join(User, FeedbackSubmission.submitted_by == User.id)
        .where(FeedbackSubmission.admin_id == admin_id)
        .order_by(FeedbackSubmission.submitted_at.desc())
        .limit(8)
    ).all()
    recent_submissions = [
        {
            "id": sub.id,
            "feedback_form_id": sub.feedback_form_id,
            "submission_reference": sub.submission_reference,
            "equipment_name": eq_name,
            "equipment_identifier": eq_ident,
            "assigned_user": u_name,
            "submitted_at": sub.submitted_at,
            "status": "SUBMITTED",
        }
        for sub, eq_name, eq_ident, u_name in recent_sub_rows
    ]

    rating_profile, rating_profile_by_equipment, equipment_stats = _compute_rating_and_equipment_charts(
        db, admin_id=admin_id, user_group_ids=user_group_ids
    )
    formation_user_groups = _build_formation_user_groups(db, admin_id=admin_id)

    return {
        "kpis": {
            "total_distributions": total_distributions,
            "total_equipment_distributed": total_equipment,
            "total_users": total_users,
            "total_submitted_forms": total_submitted,
            "pending_forms": pending_forms,
            "in_progress_forms": in_progress,
            "completion_percentage": completion_pct,
        },
        "submission_breakdown": [
            {"name": "Submitted", "value": total_submitted},
            {"name": "In Progress", "value": in_progress},
            {"name": "Pending", "value": max(0, pending_forms - in_progress)},
        ],
        "distribution_progress": distribution_progress,
        "user_performance": user_performance,
        "classification_analytics": classification_analytics,
        "rating_profile": rating_profile,
        "rating_profile_by_equipment": rating_profile_by_equipment,
        "equipment_stats": equipment_stats,
        "formation_user_groups": formation_user_groups,
        "recent_distributions": distribution_progress[:8],
        "recent_submissions": recent_submissions,
    }


# =========================================================
# USER DASHBOARD (PRD §4.3)
# =========================================================

def get_user_dashboard(db: Session, principal: PrincipalContext) -> dict[str, Any]:
    from app.services.submission_service import list_user_assigned_forms

    all_forms = list_user_assigned_forms(db, principal)
    completed = [f for f in all_forms if f["status"] == FeedbackFormStatus.SUBMITTED.value]
    pending = [f for f in all_forms if f["status"] != FeedbackFormStatus.SUBMITTED.value]
    total = len(all_forms)
    pct = round((len(completed) / total) * 100, 1) if total > 0 else 0.0

    # Sub-Users directly under this User (so parent User can track their Sub-Users' progress)
    sub_user_rows = db.scalars(
        select(User)
        .where(User.parent_user_id == principal.user_id, User.role == UserRole.USER.value)
        .order_by(User.full_name.asc())
    ).all()
    sub_users = []
    for su in sub_user_rows:
        su_total = (
            db.scalar(select(func.count(FeedbackForm.id)).where(FeedbackForm.assigned_user_id == su.id)) or 0
        )
        su_sub = (
            db.scalar(
                select(func.count(FeedbackForm.id)).where(
                    FeedbackForm.assigned_user_id == su.id,
                    FeedbackForm.status == FeedbackFormStatus.SUBMITTED.value,
                )
            )
            or 0
        )
        sub_users.append(
            {
                "id": su.id,
                "username": su.username,
                "full_name": su.full_name,
                "unit_designation": su.unit_designation,
                "contact_info": su.contact_info,
                "is_active": su.is_active,
                "assigned_forms": su_total,
                "submitted_forms": su_sub,
                "pending_forms": max(0, su_total - su_sub),
                "completion_percentage": round((su_sub / su_total) * 100, 1) if su_total > 0 else 0.0,
            }
        )

    return {
        "kpis": {
            "total_assigned_forms": total,
            "pending_forms": len(pending),
            "completed_forms": len(completed),
            "completion_percentage": pct,
        },
        "pending_forms": pending,
        "completed_forms": completed,
        "sub_users": sub_users,
    }


# =========================================================
# CSV & EXCEL (.xlsx) ROLE-SCOPED EXPORTS (PRD §11.3)
# =========================================================

def export_feedback_records(
    db: Session,
    principal: PrincipalContext,
    *,
    export_format: str = "csv",
    admin_filter_id: Optional[str] = None,
    distribution_id: Optional[str] = None,
    category_id: Optional[str] = None,
    user_id: Optional[str] = None,
    template_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    search: Optional[str] = None,
) -> tuple[bytes, str, str]:
    """
    Exports filtered feedback records respecting strict role & ownership isolation.
    Includes summary columns plus average CO/CSO rating and key feedback excerpts.
    """
    listing = list_feedback_records(
        db,
        principal,
        admin_filter_id=admin_filter_id,
        distribution_id=distribution_id,
        category_id=category_id,
        user_id=user_id,
        template_id=template_id,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        search=search,
        limit=1000,
        offset=0,
    )
    rows = listing["items"]

    # Enrich submitted rows with CO/CSO average rating and text highlights
    sub_ids = [r["submission_id"] for r in rows if r.get("submission_id")]
    sub_map: dict[str, FeedbackSubmission] = {}
    if sub_ids:
        subs = db.scalars(select(FeedbackSubmission).where(FeedbackSubmission.id.in_(sub_ids))).all()
        sub_map = {s.id: s for s in subs}

    headers = [
        "Form Reference",
        "Submission Reference",
        "Status",
        "Distribution Ref",
        "Distribution Name",
        "Equipment Name",
        "Equipment Identifier",
        "Serial Number",
        "Classification",
        "Admin Formation",
        "Assigned User",
        "Template & Version",
        "Submitted At (UTC)",
        "Avg CO/CSO Rating (1-5)",
        "Present Serviceability",
        "Major Advantages",
        "Major Disadvantages",
        "Integrity Checksum (SHA-256)",
    ]

    export_matrix: list[list[Any]] = []
    for r in rows:
        avg_rating_str = "-"
        serv_text = ""
        adv_text = ""
        dis_text = ""
        sub_obj = sub_map.get(r["submission_id"]) if r.get("submission_id") else None
        if sub_obj and isinstance(sub_obj.response_json, dict):
            secs = sub_obj.response_json.get("sections", {})
            serv_text = (secs.get("present_serviceability") or {}).get("text", "")
            adv_text = (secs.get("major_advantages") or {}).get("text", "")
            dis_text = (secs.get("major_disadvantages") or {}).get("text", "")
            ratings_dict = (secs.get("co_cso_recommendations") or {}).get("ratings", {})
            valid_nums = [v for v in ratings_dict.values() if isinstance(v, (int, float))]
            if valid_nums:
                avg_rating_str = f"{sum(valid_nums) / len(valid_nums):.2f}"

        export_matrix.append(
            [
                r["form_reference"],
                r["submission_reference"] or "-",
                r["status"],
                r["distribution_reference"],
                r["distribution_name"],
                r["equipment_name"],
                r["equipment_identifier"],
                r["serial_number"] or "-",
                r["category_name"],
                r["admin_name"],
                r["assigned_user_name"] or "Unassigned",
                f"{r['template_name']} (v{r['template_version_number']})",
                r["submitted_at"].strftime("%Y-%m-%d %H:%M:%S") if r["submitted_at"] else "-",
                avg_rating_str,
                serv_text,
                adv_text,
                dis_text,
                r["integrity_checksum"] or "-",
            ]
        )

    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M")
    if export_format.lower() == "xlsx":
        wb = Workbook()
        ws = wb.active
        ws.title = "Equipment Feedback Report"

        header_fill = PatternFill(start_color="3F4A36", end_color="3F4A36", fill_type="solid")
        header_font = Font(bold=True, color="FFFFFF")

        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="left", vertical="center")

        for data_row in export_matrix:
            ws.append(data_row)

        for column_cells in ws.columns:
            max_len = max(len(str(c.value or "")) for c in column_cells[:50])
            col_letter = column_cells[0].column_letter
            ws.column_dimensions[col_letter].width = min(max(max_len + 3, 14), 48)

        buf = io.BytesIO()
        wb.save(buf)
        return (
            buf.getvalue(),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"efams_feedback_report_{ts}.xlsx",
        )

    # Default CSV
    s_buf = io.StringIO()
    writer = csv.writer(s_buf)
    writer.writerow(headers)
    writer.writerows(export_matrix)
    return (
        s_buf.getvalue().encode("utf-8-sig"),
        "text/csv; charset=utf-8",
        f"efams_feedback_report_{ts}.csv",
    )
