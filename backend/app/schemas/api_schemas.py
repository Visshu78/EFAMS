from datetime import date, datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


# ==========================================
# AUTHENTICATION & PROFILE SCHEMAS
# ==========================================

class LoginRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=80)
    password: str = Field(..., min_length=4, max_length=128)
    captcha_id: Optional[str] = Field(default=None, max_length=128)
    captcha_answer: Optional[str] = Field(default=None, max_length=16)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=16)


class UserSummaryOut(BaseModel):
    id: str
    username: str
    full_name: str
    email: Optional[str] = None
    contact_info: Optional[str] = None
    unit_designation: Optional[str] = None
    role: str
    created_by_admin_id: Optional[str] = None
    parent_user_id: Optional[str] = None
    owning_admin_name: Optional[str] = None
    is_active: bool
    must_change_password: bool = False
    created_at: datetime
    updated_at: datetime


class AuthTokensOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserSummaryOut


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=4)
    new_password: str = Field(..., min_length=8, max_length=128)


class ForgotPasswordRequestCreate(BaseModel):
    username: str = Field(..., min_length=2, max_length=80)
    reason: Optional[str] = Field(default="", max_length=400)


class ResolvePasswordResetRequest(BaseModel):
    action: Literal["APPROVE", "REJECT"]
    temporary_password: Optional[str] = Field(default=None, min_length=4, max_length=128)
    resolution_notes: Optional[str] = Field(default="", max_length=300)


class ProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=160)
    email: Optional[str] = Field(default=None, max_length=180)
    contact_info: Optional[str] = Field(default=None, max_length=120)
    unit_designation: Optional[str] = Field(default=None, max_length=160)


class SessionOut(BaseModel):
    id: str
    ip_address: Optional[str] = None
    user_agent: Optional[str] = None
    created_at: datetime
    expires_at: datetime
    is_current: bool = False


# ==========================================
# ADMIN & USER MANAGEMENT SCHEMAS
# ==========================================

class CreateAccountRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=80, pattern=r"^[a-zA-Z0-9_.\-]+$")
    full_name: str = Field(..., min_length=2, max_length=160)
    email: Optional[str] = Field(default=None, max_length=180)
    contact_info: Optional[str] = Field(default=None, max_length=120)
    unit_designation: Optional[str] = Field(default=None, max_length=160)
    password: str = Field(..., min_length=4, max_length=128)
    is_active: bool = True
    admin_id: Optional[str] = None
    parent_user_id: Optional[str] = None

    @field_validator("email")
    @classmethod
    def normalize_empty_email(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            return None
        return v.strip().lower() if v else None


class UpdateAccountRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=160)
    email: Optional[str] = Field(default=None, max_length=180)
    contact_info: Optional[str] = Field(default=None, max_length=120)
    unit_designation: Optional[str] = Field(default=None, max_length=160)
    is_active: Optional[bool] = None

    @field_validator("email")
    @classmethod
    def normalize_empty_email(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not v.strip():
            return None
        return v.strip().lower() if v else None


class ResetCredentialRequest(BaseModel):
    new_password: str = Field(..., min_length=4, max_length=128)


# ==========================================
# DYNAMIC 7-SECTION FORM BUILDER SCHEMAS
# ==========================================

FieldTypeLiteral = Literal[
    "short_text",
    "long_text",
    "number",
    "date",
    "month_year",
    "dropdown",
    "radio",
    "binary",
]

CellInputTypeLiteral = Literal[
    "short_text",
    "long_text",
    "number",
    "dropdown",
]

SectionKindLiteral = Literal[
    "FIELD_GROUP",
    "LONG_TEXT",
    "DYNAMIC_TABLE",
    "RATING_MATRIX",
]


class FormFieldConfig(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    label: str = Field(..., min_length=1, max_length=240)
    field_type: FieldTypeLiteral = "short_text"
    required: bool = True
    placeholder: Optional[str] = ""
    help_text: Optional[str] = ""
    options: List[str] = Field(default_factory=list)


class TableRowConfig(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    label: str = Field(..., min_length=1, max_length=240)
    required: bool = True


class TableColumnConfig(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    header: str = Field(..., min_length=1, max_length=200)
    input_type: CellInputTypeLiteral = "short_text"
    required: bool = True
    placeholder: Optional[str] = ""
    options: List[str] = Field(default_factory=list)


class RatingParameterConfig(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    label: str = Field(..., min_length=1, max_length=240)
    description: Optional[str] = ""
    required: bool = True


class FormSectionConfig(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    section_number: int = Field(..., ge=1, le=50)
    kind: SectionKindLiteral
    is_core: Optional[bool] = False
    title: str = Field(..., min_length=1, max_length=240)
    description: Optional[str] = ""
    required: bool = True
    placeholder: Optional[str] = ""
    max_length: Optional[int] = 4000
    # For FIELD_GROUP (Section 1: Basic Details)
    fields: List[FormFieldConfig] = Field(default_factory=list)
    # For DYNAMIC_TABLE (Sections 3 & 6)
    row_header_label: Optional[str] = "Parameter"
    rows: List[TableRowConfig] = Field(default_factory=list)
    columns: List[TableColumnConfig] = Field(default_factory=list)
    # For RATING_MATRIX (Section 7: Recommendations of CO/CSO)
    parameters: List[RatingParameterConfig] = Field(default_factory=list)


class FormSchemaDocument(BaseModel):
    schema_format_version: str = "1.0"
    sections: List[FormSectionConfig] = Field(..., min_length=1, max_length=50)


class CreateTemplateRequest(BaseModel):
    name: str = Field(..., min_length=3, max_length=200)
    description: Optional[str] = ""
    source_template_id: Optional[str] = None
    draft_schema_json: Optional[FormSchemaDocument] = None


class UpdateTemplateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = None
    status: Optional[Literal["DRAFT", "ACTIVE", "INACTIVE"]] = None
    draft_schema_json: Optional[FormSchemaDocument] = None


class PublishTemplateRequest(BaseModel):
    change_notes: Optional[str] = Field(default="Published configuration snapshot", max_length=1000)


# ==========================================
# EQUIPMENT CLASSIFICATION SCHEMAS
# ==========================================

class CreateCategoryRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=140)
    description: Optional[str] = ""
    is_active: bool = True


class UpdateCategoryRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=140)
    description: Optional[str] = None
    is_active: Optional[bool] = None


# ==========================================
# DISTRIBUTION & BULK ASSIGNMENT SCHEMAS
# ==========================================

class AllocationRuleInput(BaseModel):
    """Allows assigning ranges or counts during distribution creation or bulk update."""
    user_id: str
    start_sequence: int = Field(..., ge=1)
    end_sequence: int = Field(..., ge=1)


class CustomItemIdentifierInput(BaseModel):
    sequence: int = Field(..., ge=1)
    equipment_identifier: Optional[str] = None
    serial_number: Optional[str] = None
    assigned_user_id: Optional[str] = None


class CreateDistributionRequest(BaseModel):
    distribution_name: str = Field(..., min_length=3, max_length=200)
    equipment_name: str = Field(..., min_length=2, max_length=200)
    equipment_category_id: str
    equipment_description: Optional[str] = ""
    total_quantity: int = Field(..., ge=1, le=5000)
    template_id: str  # Resolves latest published version of selected template
    identifier_prefix: Optional[str] = Field(default=None, max_length=40)
    distribution_date: date
    remarks: Optional[str] = ""
    save_as_draft: bool = False
    # Flexible assignment options on creation:
    default_user_id: Optional[str] = None
    allocations: List[AllocationRuleInput] = Field(default_factory=list)
    custom_items: List[CustomItemIdentifierInput] = Field(default_factory=list)


class BulkAssignEquipmentRequest(BaseModel):
    user_id: str
    equipment_item_ids: List[str] = Field(default_factory=list)
    start_sequence: Optional[int] = Field(default=None, ge=1)
    end_sequence: Optional[int] = Field(default=None, ge=1)


class UpdateDistributionStatusRequest(BaseModel):
    status: Literal["DRAFT", "ACTIVE", "CANCELLED"]


class UpdateEquipmentItemMetaRequest(BaseModel):
    serial_number: Optional[str] = Field(default=None, max_length=120)
    assigned_user_id: Optional[str] = None


# ==========================================
# USER FEEDBACK SUBMISSION SCHEMAS
# ==========================================

class SaveDraftRequest(BaseModel):
    response_json: Dict[str, Any]


class FinalSubmitRequest(BaseModel):
    response_json: Dict[str, Any]
    confirm_final_lock: bool = Field(
        ..., description="Explicit confirmation that submission will be permanently locked."
    )
    source_mode: Literal["DIGITAL", "OCR_ASSISTED"] = "DIGITAL"


class GenerateAISummaryRequest(BaseModel):
    distribution_id: Optional[str] = None
    category_id: Optional[str] = None
    equipment_name: Optional[str] = None
    user_id: Optional[str] = None
    date_from: Optional[date] = None
    date_to: Optional[date] = None


class SendNotificationRequest(BaseModel):
    scope: Literal["USERS", "DISTRIBUTION_PENDING", "UNIT", "SYSTEM"] = "USERS"
    user_ids: List[str] = Field(default_factory=list)
    distribution_id: Optional[str] = None
    branch_admin_id: Optional[str] = None
    title: str = Field(min_length=2, max_length=160)
    message: str = Field(min_length=2, max_length=1500)
    link_path: Optional[str] = Field(default=None, max_length=255)


class ReviewSubmissionRequest(BaseModel):
    decision: Literal["APPROVE", "REJECT"]
    remarks: Optional[str] = Field(default=None, max_length=1000)
