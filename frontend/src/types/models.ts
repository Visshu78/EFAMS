export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'USER';

export interface UserSummary {
  id: string;
  username: string;
  full_name: string;
  email?: string | null;
  contact_info?: string | null;
  unit_designation?: string | null;
  role: UserRole;
  created_by_admin_id?: string | null;
  parent_user_id?: string | null;
  owning_admin_name?: string | null;
  is_active: boolean;
  must_change_password?: boolean;
  created_at: string;
  updated_at: string;
}

export type FieldType =
  | 'short_text'
  | 'long_text'
  | 'number'
  | 'date'
  | 'month_year'
  | 'dropdown'
  | 'radio'
  | 'binary';

export type CellInputType = 'short_text' | 'long_text' | 'number' | 'dropdown';
export type SectionKind = 'FIELD_GROUP' | 'LONG_TEXT' | 'DYNAMIC_TABLE' | 'RATING_MATRIX';

export interface FormFieldConfig {
  id: string;
  label: string;
  field_type: FieldType;
  required: boolean;
  placeholder?: string;
  help_text?: string;
  options: string[];
}

export interface TableRowConfig {
  id: string;
  label: string;
  required: boolean;
}

export interface TableColumnConfig {
  id: string;
  header: string;
  input_type: CellInputType;
  required: boolean;
  placeholder?: string;
  options: string[];
}

export interface RatingParameterConfig {
  id: string;
  label: string;
  description?: string;
  required: boolean;
}

export interface FormSectionConfig {
  id: string;
  section_number: number;
  kind: SectionKind;
  is_core?: boolean;
  title: string;
  description?: string;
  required: boolean;
  placeholder?: string;
  max_length?: number;
  fields: FormFieldConfig[];
  row_header_label?: string;
  rows: TableRowConfig[];
  columns: TableColumnConfig[];
  parameters: RatingParameterConfig[];
}

export interface FormSchemaDocument {
  schema_format_version: string;
  sections: FormSectionConfig[];
}

export interface FormResponsePayload {
  sections: Record<string, any>;
}
