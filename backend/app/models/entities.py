import enum
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, JSONBType


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class UserRole(str, enum.Enum):
    SUPER_ADMIN = "SUPER_ADMIN"
    ADMIN = "ADMIN"
    USER = "USER"


class TemplateStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"


class DistributionStatus(str, enum.Enum):
    DRAFT = "DRAFT"
    ACTIVE = "ACTIVE"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


class EquipmentItemStatus(str, enum.Enum):
    UNASSIGNED = "UNASSIGNED"
    ASSIGNED = "ASSIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    SUBMITTED = "SUBMITTED"


class FeedbackFormStatus(str, enum.Enum):
    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    SUBMITTED = "SUBMITTED"


class SubmissionSourceMode(str, enum.Enum):
    DIGITAL = "DIGITAL"
    OCR_ASSISTED = "OCR_ASSISTED"  # Reserved for Future Phase 12.1


class PasswordResetStatus(str, enum.Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        Index("ix_users_role_active", "role", "is_active"),
        Index("ix_users_created_by_admin", "created_by_admin_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    username: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(180), unique=True, nullable=True)
    contact_info: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    unit_designation: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    created_by_admin_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    parent_user_id: Mapped[Optional[str]] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    must_change_password: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    password_changed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=True)
    password_history_json: Mapped[Optional[list[str]]] = mapped_column(JSONBType, nullable=True)
    security_metadata: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONBType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    owning_admin: Mapped[Optional["User"]] = relationship("User", remote_side=[id], foreign_keys=[created_by_admin_id])


class UserSession(Base):
    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_user_sessions_user_active", "user_id", "revoked_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    refresh_token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class FormTemplate(Base):
    __tablename__ = "form_templates"
    __table_args__ = (Index("ix_form_templates_status", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default=TemplateStatus.DRAFT.value, nullable=False)
    draft_schema_json: Mapped[Dict[str, Any]] = mapped_column(JSONBType, nullable=False)
    current_published_version_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey(
            "form_template_versions.id",
            use_alter=True,
            name="fk_form_templates_current_version_id",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
    created_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    versions: Mapped[list["FormTemplateVersion"]] = relationship(
        "FormTemplateVersion",
        back_populates="template",
        foreign_keys="FormTemplateVersion.template_id",
        order_by="FormTemplateVersion.version_number.desc()",
    )
    current_version: Mapped[Optional["FormTemplateVersion"]] = relationship(
        "FormTemplateVersion",
        foreign_keys=[current_published_version_id],
        post_update=True,
    )


class FormTemplateVersion(Base):
    """Immutable snapshot of a published form template version."""

    __tablename__ = "form_template_versions"
    __table_args__ = (
        UniqueConstraint("template_id", "version_number", name="uq_template_version_num"),
        Index("ix_template_versions_template", "template_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    template_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("form_templates.id", ondelete="RESTRICT"), nullable=False
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    schema_json: Mapped[Dict[str, Any]] = mapped_column(JSONBType, nullable=False)
    change_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    published_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    template: Mapped["FormTemplate"] = relationship(
        "FormTemplate", back_populates="versions", foreign_keys=[template_id]
    )


class EquipmentCategory(Base):
    __tablename__ = "equipment_categories"
    __table_args__ = (
        UniqueConstraint("admin_id", "name", name="uq_admin_category_name"),
        Index("ix_equipment_categories_admin", "admin_id", "is_active"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    admin_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class Distribution(Base):
    __tablename__ = "distributions"
    __table_args__ = (
        Index("ix_distributions_admin_status", "admin_id", "status"),
        Index("ix_distributions_category", "equipment_category_id"),
        Index("ix_distributions_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    reference_code: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    distribution_name: Mapped[str] = mapped_column(String(200), nullable=False)
    admin_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    equipment_name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    equipment_category_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("equipment_categories.id", ondelete="RESTRICT"), nullable=False
    )
    equipment_description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    total_quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    template_version_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("form_template_versions.id", ondelete="RESTRICT"), nullable=False
    )
    distribution_date: Mapped[date] = mapped_column(Date, nullable=False)
    remarks: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default=DistributionStatus.ACTIVE.value, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class EquipmentItem(Base):
    __tablename__ = "equipment_items"
    __table_args__ = (
        UniqueConstraint("distribution_id", "equipment_identifier", name="uq_dist_equipment_identifier"),
        Index("ix_equipment_items_dist_seq", "distribution_id", "item_sequence"),
        Index("ix_equipment_items_admin_status", "admin_id", "status"),
        Index("ix_equipment_items_assigned_user", "assigned_user_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    distribution_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("distributions.id", ondelete="CASCADE"), nullable=False
    )
    admin_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    item_sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    equipment_identifier: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    serial_number: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    assigned_user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(24), default=EquipmentItemStatus.UNASSIGNED.value, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class FeedbackForm(Base):
    """Strictly 1 FeedbackForm per EquipmentItem."""

    __tablename__ = "feedback_forms"
    __table_args__ = (
        Index("ix_feedback_forms_admin_status", "admin_id", "status"),
        Index("ix_feedback_forms_user_status", "assigned_user_id", "status"),
        Index("ix_feedback_forms_dist_status", "distribution_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    form_reference: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    equipment_item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("equipment_items.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    distribution_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("distributions.id", ondelete="CASCADE"), nullable=False
    )
    template_version_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("form_template_versions.id", ondelete="RESTRICT"), nullable=False
    )
    assigned_user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True
    )
    admin_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    draft_response_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONBType, nullable=True)
    review_remarks: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default=FeedbackFormStatus.PENDING.value, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class FeedbackSubmission(Base):
    """Immutable submitted record with SHA-256 tamper-evident integrity seal."""

    __tablename__ = "feedback_submissions"
    __table_args__ = (
        Index("ix_submissions_admin_date", "admin_id", "submitted_at"),
        Index("ix_submissions_dist", "distribution_id"),
        Index("ix_submissions_user", "submitted_by"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    submission_reference: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    feedback_form_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("feedback_forms.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    equipment_item_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("equipment_items.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    distribution_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("distributions.id", ondelete="RESTRICT"), nullable=False
    )
    admin_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    submitted_by: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    template_version_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("form_template_versions.id", ondelete="RESTRICT"), nullable=False
    )
    response_json: Mapped[Dict[str, Any]] = mapped_column(JSONBType, nullable=False)
    source_mode: Mapped[str] = mapped_column(String(24), default=SubmissionSourceMode.DIGITAL.value, nullable=False)
    attachment_storage_key: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )  # Reserved for future OCR scan storage
    integrity_checksum: Mapped[str] = mapped_column(String(64), nullable=False)
    approval_status: Mapped[str] = mapped_column(String(24), default="PENDING_APPROVAL", nullable=False)
    reviewed_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    review_remarks: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ActivityLog(Base):
    """Append-only system activity audit trail."""

    __tablename__ = "activity_logs"
    __table_args__ = (
        Index("ix_activity_logs_created_at", "created_at"),
        Index("ix_activity_logs_actor", "actor_id"),
        Index("ix_activity_logs_admin_scope", "admin_scope_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    actor_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    actor_role: Mapped[Optional[str]] = mapped_column(String(24), nullable=True)
    admin_scope_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False)
    entity_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    metadata_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONBType, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class AISummaryRecord(Base):
    """Persists generated AI summaries with exact date-range & latest-submission coverage tracking."""

    __tablename__ = "ai_summary_records"
    __table_args__ = (
        Index("ix_ai_summary_scope_created", "admin_scope_id", "created_at"),
        Index("ix_ai_summary_dist", "distribution_id"),
        Index("ix_ai_summary_cat", "category_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    admin_scope_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    generated_by_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    distribution_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("distributions.id", ondelete="SET NULL"), nullable=True
    )
    category_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("equipment_categories.id", ondelete="SET NULL"), nullable=True
    )
    date_from: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    date_to: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    covered_until_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    submissions_analyzed: Mapped[int] = mapped_column(Integer, nullable=False)
    equipment_covered_json: Mapped[Optional[list[str]]] = mapped_column(JSONBType, nullable=True)
    average_ratings_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONBType, nullable=True)
    summary_json: Mapped[Dict[str, Any]] = mapped_column(JSONBType, nullable=False)
    elapsed_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PasswordResetRequest(Base):
    """Chain-of-command offline password reset request queue (USER -> Admin, ADMIN -> Super Admin)."""

    __tablename__ = "password_reset_requests"
    __table_args__ = (
        Index("ix_pwd_reset_status_approver", "status", "approver_admin_id"),
        Index("ix_pwd_reset_user_status", "user_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    requester_role: Mapped[str] = mapped_column(String(24), nullable=False)
    approver_admin_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default=PasswordResetStatus.PENDING.value, nullable=False)
    resolved_by: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolution_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    requested_ip: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class Notification(Base):
    """Offline in-app notifications & reminders across Super Admin, Admin, User, and Sub-User roles."""

    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notif_recipient_read_created", "recipient_user_id", "is_read", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    recipient_user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sender_user_id: Mapped[Optional[str]] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="REMINDER", nullable=False)
    link_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
