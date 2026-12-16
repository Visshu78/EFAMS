import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  FilePlus2,
  ListChecks,
  Plus,
  Printer,
  Rocket,
  Save,
  Sliders,
  Star,
  Table2,
  Trash2,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedReport } from '../../lib/api';
import {
  CellInputType,
  FieldType,
  FormFieldConfig,
  FormSchemaDocument,
  FormSectionConfig,
  RatingParameterConfig,
  SectionKind,
  TableColumnConfig,
  TableRowConfig,
} from '../../types/models';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import { Modal, PageHeader, StatusBadge } from '../../components/ui/SharedComponents';

const CORE_SECTION_IDS = new Set([
  'basic_details',
  'present_serviceability',
  'ccor_comparison_matrix',
  'major_advantages',
  'major_disadvantages',
  'improvement_recommendations',
  'co_cso_recommendations',
]);

const SECTION_KIND_LABELS: Record<SectionKind, string> = {
  FIELD_GROUP: 'Input Fields',
  LONG_TEXT: 'Written Remarks',
  DYNAMIC_TABLE: 'Table / Matrix',
  RATING_MATRIX: '1–5 Ratings',
};

export const FormBuilderPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [templates, setTemplates] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    searchParams.get('templateId') || ''
  );
  const [templateMeta, setTemplateMeta] = useState<any | null>(null);
  const [schema, setSchema] = useState<FormSchemaDocument | null>(null);
  const [activeSectionIdx, setActiveSectionIdx] = useState<number>(0);

  // Clean 2-Mode Toggle: 'edit' vs 'preview'
  const [workspaceMode, setWorkspaceMode] = useState<'edit' | 'preview'>('edit');
  const [previewSampleData, setPreviewSampleData] = useState<Record<string, any>>({});

  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [changeNotes, setChangeNotes] = useState('');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [copySourceId, setCopySourceId] = useState('');

  const [addSectionOpen, setAddSectionOpen] = useState(false);
  const [newSecTitle, setNewSecTitle] = useState('');
  const [newSecDesc, setNewSecDesc] = useState('');
  const [newSecKind, setNewSecKind] = useState<SectionKind>('FIELD_GROUP');

  const loadTemplatesList = async (preferredId?: string) => {
    const res = await apiRequest<{ items: any[] }>('/form-templates');
    setTemplates(res.items);
    const targetId = preferredId || selectedTemplateId || res.items[0]?.id || '';
    if (targetId) {
      setSelectedTemplateId(targetId);
      setSearchParams({ templateId: targetId }, { replace: true });
    }
  };

  const loadTemplateDetail = async (id: string) => {
    if (!id) return;
    try {
      const detail = await apiRequest(`/form-templates/${id}`);
      setTemplateMeta(detail);
      setSchema(detail.draft_schema_json);
      setActiveSectionIdx(0);
      setPreviewSampleData({});
    } catch (err) {
      if (err instanceof ApiError) setBanner({ type: 'err', text: err.message });
    }
  };

  useEffect(() => {
    loadTemplatesList();
  }, []);

  useEffect(() => {
    if (selectedTemplateId) {
      loadTemplateDetail(selectedTemplateId);
    }
  }, [selectedTemplateId]);

  const handleSaveDraft = async () => {
    if (!selectedTemplateId || !schema || !templateMeta) return;
    setSaving(true);
    setBanner(null);
    try {
      const updated = await apiRequest(`/form-templates/${selectedTemplateId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: templateMeta.name,
          description: templateMeta.description,
          draft_schema_json: schema,
        }),
      });
      setTemplateMeta(updated);
      setSchema(updated.draft_schema_json);
      setBanner({
        type: 'ok',
        text: 'Draft saved. Publish a new version when ready to make changes live for new distributions.',
      });
      loadTemplatesList(selectedTemplateId);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to save draft.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePublishNewVersion = async () => {
    if (!selectedTemplateId || !schema || !templateMeta) return;
    setPublishing(true);
    setBanner(null);
    try {
      await apiRequest(`/form-templates/${selectedTemplateId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: templateMeta.name,
          description: templateMeta.description,
          draft_schema_json: schema,
        }),
      });
      const pubRes = await apiRequest(`/form-templates/${selectedTemplateId}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          change_notes: changeNotes || 'Published updated form configuration',
        }),
      });
      setPublishModalOpen(false);
      setChangeNotes('');
      await loadTemplateDetail(selectedTemplateId);
      await loadTemplatesList(selectedTemplateId);
      setBanner({
        type: 'ok',
        text: `Published Version v${pubRes.version_number}. New distributions will use v${pubRes.version_number}; existing distributions stay on their original version.`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to publish version.',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest('/form-templates', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          description: newDesc,
          source_template_id: copySourceId || null,
        }),
      });
      const copiedFrom = templates.find((t) => t.id === copySourceId)?.name;
      setCreateModalOpen(false);
      setNewName('');
      setNewDesc('');
      setCopySourceId('');
      await loadTemplatesList(created.id);
      setSelectedTemplateId(created.id);
      setBanner({
        type: 'ok',
        text: copiedFrom
          ? `Created "${created.name}" as a copy of "${copiedFrom}". You can now modify only the parameters you want.`
          : `Created new template "${created.name}".`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Failed to create template.',
      });
    }
  };

  // --- Section Helpers (including Adding & Removing Custom Sections!) ---
  const updateSections = (nextSections: FormSectionConfig[]) => {
    if (!schema) return;
    const numbered = nextSections.map((s, idx) => ({ ...s, section_number: idx + 1 }));
    setSchema({ ...schema, sections: numbered });
  };

  const handleAddNewSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!schema || !newSecTitle.trim()) return;

    const uid = Date.now().toString().slice(-6);
    const newSec: FormSectionConfig = {
      id: `custom_sec_${uid}`,
      section_number: schema.sections.length + 1,
      kind: newSecKind,
      is_core: false,
      title: newSecTitle.trim(),
      description: newSecDesc.trim(),
      required: true,
      placeholder: 'Enter remarks...',
      max_length: 4000,
      fields:
        newSecKind === 'FIELD_GROUP'
          ? [
              {
                id: `fld_${uid}_1`,
                label: 'Parameter 1',
                field_type: 'short_text',
                required: true,
                placeholder: '',
                help_text: '',
                options: [],
              },
            ]
          : [],
      row_header_label: 'Item / Parameter',
      rows: [],
      columns:
        newSecKind === 'DYNAMIC_TABLE'
          ? [
              {
                id: `col_${uid}_1`,
                header: 'Column 1',
                input_type: 'short_text',
                required: true,
                placeholder: '',
                options: [],
              },
              {
                id: `col_${uid}_2`,
                header: 'Column 2',
                input_type: 'short_text',
                required: false,
                placeholder: '',
                options: [],
              },
            ]
          : [],
      parameters:
        newSecKind === 'RATING_MATRIX'
          ? [
              {
                id: `eval_${uid}_1`,
                label: 'Evaluation Criterion 1',
                description: '',
                required: true,
              },
            ]
          : [],
    };

    const next = [...schema.sections, newSec];
    updateSections(next);
    setActiveSectionIdx(next.length - 1);
    setAddSectionOpen(false);
    setNewSecTitle('');
    setNewSecDesc('');
    setWorkspaceMode('edit');
  };

  const removeCustomSection = (idx: number) => {
    if (!schema) return;
    const sec = schema.sections[idx];
    const isCore = Boolean(sec.is_core) || CORE_SECTION_IDS.has(sec.id);
    if (isCore || schema.sections.length <= 7) return;
    const next = schema.sections.filter((_, i) => i !== idx);
    updateSections(next);
    setActiveSectionIdx(Math.max(0, idx - 1));
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    if (!schema) return;
    const target = idx + dir;
    if (target < 0 || target >= schema.sections.length) return;
    const copy = [...schema.sections];
    const [removed] = copy.splice(idx, 1);
    copy.splice(target, 0, removed);
    updateSections(copy);
    setActiveSectionIdx(target);
  };

  const updateActiveSection = (patch: Partial<FormSectionConfig>) => {
    if (!schema) return;
    const copy = [...schema.sections];
    copy[activeSectionIdx] = { ...copy[activeSectionIdx], ...patch };
    updateSections(copy);
  };

  const activeSection = schema?.sections[activeSectionIdx] || null;
  const isActiveCore =
    activeSection && (Boolean(activeSection.is_core) || CORE_SECTION_IDS.has(activeSection.id));

  // Field helpers
  const addField = () => {
    if (!activeSection) return;
    const nextField: FormFieldConfig = {
      id: `fld_${Date.now().toString().slice(-5)}`,
      label: `New Field ${activeSection.fields.length + 1}`,
      field_type: 'short_text',
      required: false,
      placeholder: '',
      help_text: '',
      options: [],
    };
    updateActiveSection({ fields: [...activeSection.fields, nextField] });
  };

  const updateField = (fIdx: number, patch: Partial<FormFieldConfig>) => {
    if (!activeSection) return;
    const copy = [...activeSection.fields];
    copy[fIdx] = { ...copy[fIdx], ...patch };
    updateActiveSection({ fields: copy });
  };

  const removeField = (fIdx: number) => {
    if (!activeSection || activeSection.fields.length <= 1) return;
    updateActiveSection({ fields: activeSection.fields.filter((_, i) => i !== fIdx) });
  };

  const moveField = (fIdx: number, dir: -1 | 1) => {
    if (!activeSection) return;
    const target = fIdx + dir;
    if (target < 0 || target >= activeSection.fields.length) return;
    const copy = [...activeSection.fields];
    const [rem] = copy.splice(fIdx, 1);
    copy.splice(target, 0, rem);
    updateActiveSection({ fields: copy });
  };

  // Table helpers
  const addTableRow = () => {
    if (!activeSection) return;
    const nextRow: TableRowConfig = {
      id: `row_${Date.now().toString().slice(-5)}`,
      label: `Parameter ${activeSection.rows.length + 1}`,
      required: true,
    };
    updateActiveSection({ rows: [...activeSection.rows, nextRow] });
  };

  const updateTableRow = (rIdx: number, patch: Partial<TableRowConfig>) => {
    if (!activeSection) return;
    const copy = [...activeSection.rows];
    copy[rIdx] = { ...copy[rIdx], ...patch };
    updateActiveSection({ rows: copy });
  };

  const removeTableRow = (rIdx: number) => {
    if (!activeSection) return;
    updateActiveSection({ rows: activeSection.rows.filter((_, i) => i !== rIdx) });
  };

  const moveTableRow = (rIdx: number, dir: -1 | 1) => {
    if (!activeSection) return;
    const target = rIdx + dir;
    if (target < 0 || target >= activeSection.rows.length) return;
    const copy = [...activeSection.rows];
    const [rem] = copy.splice(rIdx, 1);
    copy.splice(target, 0, rem);
    updateActiveSection({ rows: copy });
  };

  const addTableColumn = () => {
    if (!activeSection) return;
    const nextCol: TableColumnConfig = {
      id: `col_${Date.now().toString().slice(-5)}`,
      header: `Column ${activeSection.columns.length + 1}`,
      input_type: 'short_text',
      required: false,
      placeholder: '',
      options: [],
    };
    updateActiveSection({ columns: [...activeSection.columns, nextCol] });
  };

  const updateTableColumn = (cIdx: number, patch: Partial<TableColumnConfig>) => {
    if (!activeSection) return;
    const copy = [...activeSection.columns];
    copy[cIdx] = { ...copy[cIdx], ...patch };
    updateActiveSection({ columns: copy });
  };

  const removeTableColumn = (cIdx: number) => {
    if (!activeSection || activeSection.columns.length <= 1) return;
    updateActiveSection({ columns: activeSection.columns.filter((_, i) => i !== cIdx) });
  };

  const moveTableColumn = (cIdx: number, dir: -1 | 1) => {
    if (!activeSection) return;
    const target = cIdx + dir;
    if (target < 0 || target >= activeSection.columns.length) return;
    const copy = [...activeSection.columns];
    const [rem] = copy.splice(cIdx, 1);
    copy.splice(target, 0, rem);
    updateActiveSection({ columns: copy });
  };

  // Rating helpers
  const addRatingParam = () => {
    if (!activeSection) return;
    const nextParam: RatingParameterConfig = {
      id: `eval_${Date.now().toString().slice(-5)}`,
      label: `Evaluation Criterion ${activeSection.parameters.length + 1}`,
      description: '',
      required: true,
    };
    updateActiveSection({ parameters: [...activeSection.parameters, nextParam] });
  };

  const updateRatingParam = (pIdx: number, patch: Partial<RatingParameterConfig>) => {
    if (!activeSection) return;
    const copy = [...activeSection.parameters];
    copy[pIdx] = { ...copy[pIdx], ...patch };
    updateActiveSection({ parameters: copy });
  };

  const removeRatingParam = (pIdx: number) => {
    if (!activeSection || activeSection.parameters.length <= 1) return;
    updateActiveSection({ parameters: activeSection.parameters.filter((_, i) => i !== pIdx) });
  };

  const moveRatingParam = (pIdx: number, dir: -1 | 1) => {
    if (!activeSection) return;
    const target = pIdx + dir;
    if (target < 0 || target >= activeSection.parameters.length) return;
    const copy = [...activeSection.parameters];
    const [rem] = copy.splice(pIdx, 1);
    copy.splice(target, 0, rem);
    updateActiveSection({ parameters: copy });
  };

  return (
    <div>
      <PageHeader
        title="Edit Form"
        description="Customize sections, add new sections, configure fields, tables, and 1–5 ratings, then publish a version."
        actions={
          <>
            <button onClick={() => setCreateModalOpen(true)} className="btn-secondary">
              <FilePlus2 className="w-4 h-4" />
              New Form
            </button>
            <button
              onClick={() =>
                selectedTemplateId &&
                downloadAuthenticatedReport(
                  `/form-templates/${selectedTemplateId}/printable-pdf?use_draft=true`,
                  `${templateMeta?.code || 'assessment'}_printable_form.pdf`
                )
              }
              disabled={!schema}
              className="btn-secondary"
              title="Download printable A4 assessment form (B&W PDF)"
            >
              <Printer className="w-4 h-4" />
              Download Printable Form
            </button>
            <button onClick={handleSaveDraft} disabled={saving || !schema} className="btn-secondary">
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Draft'}
            </button>
            <button
              onClick={() => setPublishModalOpen(true)}
              disabled={!schema}
              className="btn-primary"
            >
              <Rocket className="w-4 h-4" />
              Publish Version
            </button>
          </>
        }
      />

      {banner && (
        <div
          className={`mb-5 p-3.5 rounded-md border text-sm flex items-center justify-between gap-3 ${
            banner.type === 'ok'
              ? 'bg-sage-bg text-sage-text border-olive/30'
              : 'bg-crimson/10 text-crimson border-crimson/40'
          }`}
        >
          <span className="font-medium">{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {/* Clean Top Bar: Template Picker + Edit / Preview Segmented Toggle */}
      <div className="card-surface p-4 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <select
            value={selectedTemplateId}
            onChange={(e) => {
              setSelectedTemplateId(e.target.value);
              setSearchParams({ templateId: e.target.value });
            }}
            className="input-field sm:max-w-md font-semibold"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {t.current_version_number ? `(v${t.current_version_number})` : '(Draft)'}
              </option>
            ))}
          </select>

          {templateMeta && (
            <div className="flex items-center gap-2">
              <StatusBadge status={templateMeta.status} />
              <span className="text-xs text-muted">
                {templateMeta.current_version_number
                  ? `Active v${templateMeta.current_version_number}`
                  : 'Unpublished'}
              </span>
            </div>
          )}
        </div>

        {/* Clean 2-Mode Switch */}
        <div className="inline-flex rounded-md border border-khakiborder bg-subtle p-1 shrink-0">
          <button
            type="button"
            onClick={() => setWorkspaceMode('edit')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 rounded text-xs font-bold transition-colors ${
              workspaceMode === 'edit' ? 'bg-olive text-white shadow-sm' : 'text-ink hover:bg-chrome'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            Edit Sections ({schema?.sections.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceMode('preview')}
            className={`inline-flex items-center gap-2 px-4 py-1.5 rounded text-xs font-bold transition-colors ${
              workspaceMode === 'preview'
                ? 'bg-olive text-white shadow-sm'
                : 'text-ink hover:bg-chrome'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Preview Full Form
          </button>
        </div>
      </div>

      {/* MODE 2: Clean Full Form Preview */}
      {schema && workspaceMode === 'preview' ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded bg-chrome border border-khakiborder flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <CheckCircle2 className="w-4 h-4 text-olive" />
              User Preview — Showing all {schema.sections.length} sections exactly as field users see them
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  selectedTemplateId &&
                  downloadAuthenticatedReport(
                    `/form-templates/${selectedTemplateId}/printable-pdf?use_draft=true`,
                    `${templateMeta?.code || 'assessment'}_printable_form.pdf`
                  )
                }
                className="btn-primary py-1.5 px-3 text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                Download / Print Blank Form (PDF)
              </button>
              <button
                onClick={() => setWorkspaceMode('edit')}
                className="btn-secondary py-1.5 px-3 text-xs"
              >
                Back to Editing
              </button>
            </div>
          </div>
          <DynamicFormRenderer
            schema={schema}
            value={previewSampleData}
            onChange={setPreviewSampleData}
          />
        </div>
      ) : schema && activeSection ? (
        /* MODE 1: Clean 2-Column Editor (Left: Sections + Add Section | Right: Selected Section Editor) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Sections List + "+ Add Section" */}
          <div className="lg:col-span-4 card-surface overflow-hidden">
            <div className="px-4 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  Form Sections ({schema.sections.length})
                </h3>
                <p className="text-xs text-muted">Click to edit or use arrows to reorder</p>
              </div>
              <button
                type="button"
                onClick={() => setAddSectionOpen(true)}
                className="btn-primary py-1.5 px-3 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Section
              </button>
            </div>

            <div className="divide-y divide-khakiborder">
              {schema.sections.map((sec, idx) => {
                const isSelected = idx === activeSectionIdx;
                const isCore = Boolean(sec.is_core) || CORE_SECTION_IDS.has(sec.id);
                return (
                  <div
                    key={sec.id}
                    onClick={() => setActiveSectionIdx(idx)}
                    className={`p-3.5 cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      isSelected ? 'bg-sage-bg border-l-4 border-l-olive' : 'hover:bg-subtle'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-olive">Section {idx + 1}</span>
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-subtle border border-khakiborder text-muted">
                          {SECTION_KIND_LABELS[sec.kind]}
                        </span>
                        {!isCore && (
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gold/20 text-ink">
                            Custom
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold text-ink truncate mt-1">{sec.title}</p>
                    </div>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        className="p-1.5 rounded hover:bg-chrome disabled:opacity-30"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === schema.sections.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        className="p-1.5 rounded hover:bg-chrome disabled:opacity-30"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN: Spacious Section Configuration */}
          <div className="lg:col-span-8 card-surface overflow-hidden">
            <div className="px-5 py-4 bg-chrome border-b border-khakiborder flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-olive">
                  Editing Section {activeSectionIdx + 1} • {SECTION_KIND_LABELS[activeSection.kind]}
                </span>
                <h3 className="text-base font-bold text-ink mt-0.5">{activeSection.title}</h3>
              </div>

              {!isActiveCore && (
                <button
                  type="button"
                  onClick={() => removeCustomSection(activeSectionIdx)}
                  className="btn-danger py-1.5 px-3 text-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Section
                </button>
              )}
            </div>

            <div className="p-6 space-y-6">
              {/* Basic Section Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                <div className="sm:col-span-8">
                  <label className="label-text">Section Title</label>
                  <input
                    type="text"
                    value={activeSection.title}
                    onChange={(e) => updateActiveSection({ title: e.target.value })}
                    className="input-field font-semibold"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="flex items-center gap-2.5 text-sm font-semibold text-ink cursor-pointer bg-subtle px-3.5 py-2 rounded-md border border-khakiborder">
                    <input
                      type="checkbox"
                      checked={activeSection.required}
                      onChange={(e) => updateActiveSection({ required: e.target.checked })}
                      className="accent-olive w-4 h-4"
                    />
                    Mandatory Section
                  </label>
                </div>
                <div className="sm:col-span-12">
                  <label className="label-text">Guidance Note for Users (Optional)</label>
                  <input
                    type="text"
                    value={activeSection.description || ''}
                    onChange={(e) => updateActiveSection({ description: e.target.value })}
                    placeholder="Short instruction shown under the section heading..."
                    className="input-field"
                  />
                </div>
              </div>

              {/* LONG_TEXT Editor */}
              {activeSection.kind === 'LONG_TEXT' && (
                <div className="pt-4 border-t border-khakiborder">
                  <label className="label-text">Text Box Placeholder</label>
                  <input
                    type="text"
                    value={activeSection.placeholder || ''}
                    onChange={(e) => updateActiveSection({ placeholder: e.target.value })}
                    placeholder="Hint shown inside the empty text box..."
                    className="input-field"
                  />
                </div>
              )}

              {/* FIELD_GROUP Editor */}
              {activeSection.kind === 'FIELD_GROUP' && (
                <div className="pt-4 border-t border-khakiborder space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-ink">
                      Questions / Input Fields ({activeSection.fields.length})
                    </h4>
                    <button type="button" onClick={addField} className="btn-secondary py-1.5 text-xs">
                      <Plus className="w-3.5 h-3.5" /> Add Question Field
                    </button>
                  </div>

                  <div className="space-y-3">
                    {activeSection.fields.map((fld, fIdx) => (
                      <div
                        key={fld.id}
                        className="p-4 rounded-md bg-subtle border border-khakiborder space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                          <div className="sm:col-span-6">
                            <label className="text-xs font-semibold text-muted">Field Label</label>
                            <input
                              type="text"
                              value={fld.label}
                              onChange={(e) => updateField(fIdx, { label: e.target.value })}
                              className="input-field mt-1"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <label className="text-xs font-semibold text-muted">Answer Type</label>
                            <select
                              value={fld.field_type}
                              onChange={(e) => {
                                const nextType = e.target.value as FieldType;
                                const patch: Partial<FormFieldConfig> = { field_type: nextType };
                                if (nextType === 'binary' && (!fld.options || fld.options.length !== 2)) {
                                  patch.options = ['Yes', 'No'];
                                } else if (
                                  (nextType === 'dropdown' || nextType === 'radio') &&
                                  (!fld.options || fld.options.length === 0)
                                ) {
                                  patch.options = ['Option 1', 'Option 2'];
                                }
                                updateField(fIdx, patch);
                              }}
                              className="input-field mt-1"
                            >
                              <option value="short_text">Short Text</option>
                              <option value="long_text">Paragraph</option>
                              <option value="number">Number</option>
                              <option value="date">Full Date</option>
                              <option value="month_year">Month & Year</option>
                              <option value="dropdown">Dropdown Menu</option>
                              <option value="radio">Radio Choices</option>
                              <option value="binary">Binary Choice</option>
                            </select>
                          </div>

                          <div className="sm:col-span-3 flex items-center justify-between sm:justify-end gap-2 pt-4">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-ink cursor-pointer">
                              <input
                                type="checkbox"
                                checked={fld.required}
                                onChange={(e) => updateField(fIdx, { required: e.target.checked })}
                                className="accent-olive"
                              />
                              Required
                            </label>
                            <button
                              type="button"
                              disabled={fIdx === 0}
                              onClick={() => moveField(fIdx, -1)}
                              className="p-1.5 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={fIdx === activeSection.fields.length - 1}
                              onClick={() => moveField(fIdx, 1)}
                              className="p-1.5 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={activeSection.fields.length <= 1}
                              onClick={() => removeField(fIdx)}
                              className="p-1.5 text-crimson hover:bg-crimson/10 rounded disabled:opacity-30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {fld.field_type === 'binary' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="text-xs font-semibold text-muted">
                                Binary Option 1 *
                              </label>
                              <input
                                type="text"
                                value={fld.options?.[0] ?? ''}
                                onChange={(e) =>
                                  updateField(fIdx, {
                                    options: [e.target.value, fld.options?.[1] ?? 'No'],
                                  })
                                }
                                placeholder="e.g., Yes / Recommended"
                                className="input-field mt-1 text-xs"
                              />
                            </div>
                            <div>
                              <label className="text-xs font-semibold text-muted">
                                Binary Option 2 *
                              </label>
                              <input
                                type="text"
                                value={fld.options?.[1] ?? ''}
                                onChange={(e) =>
                                  updateField(fIdx, {
                                    options: [fld.options?.[0] ?? 'Yes', e.target.value],
                                  })
                                }
                                placeholder="e.g., No / Not Recommended"
                                className="input-field mt-1 text-xs"
                              />
                            </div>
                          </div>
                        )}

                        {(fld.field_type === 'dropdown' || fld.field_type === 'radio') && (
                          <div>
                            <label className="text-xs font-semibold text-muted">
                              Choices (separate with commas)
                            </label>
                            <input
                              type="text"
                              value={(fld.options || []).join(', ')}
                              onChange={(e) =>
                                updateField(fIdx, {
                                  options: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="e.g., Plains, High Altitude, Desert"
                              className="input-field mt-1 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* DYNAMIC_TABLE Editor */}
              {activeSection.kind === 'DYNAMIC_TABLE' && (
                <div className="pt-4 border-t border-khakiborder space-y-6">
                  <div className="max-w-sm">
                    <label className="label-text">First Column Heading</label>
                    <input
                      type="text"
                      value={activeSection.row_header_label || ''}
                      onChange={(e) => updateActiveSection({ row_header_label: e.target.value })}
                      placeholder="Leave blank to use only Columns below"
                      className="input-field"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Rows */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-ink">
                          Fixed Rows ({activeSection.rows.length})
                        </h4>
                        <button
                          type="button"
                          onClick={addTableRow}
                          className="btn-secondary py-1 px-2.5 text-xs"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Row
                        </button>
                      </div>
                      {activeSection.rows.length === 0 ? (
                        <div className="p-3 rounded bg-subtle border border-dashed border-khakiborder text-xs text-muted">
                          No fixed rows (columns-only table). Users can add rows while filling the form, and the printable PDF renders blank rows under your named columns.
                        </div>
                      ) : (
                        activeSection.rows.map((row, rIdx) => (
                          <div
                            key={row.id}
                            className="p-2.5 rounded bg-subtle border border-khakiborder flex items-center gap-2"
                          >
                            <input
                              type="text"
                              value={row.label}
                              onChange={(e) => updateTableRow(rIdx, { label: e.target.value })}
                              className="input-field py-1.5 text-xs flex-1"
                            />
                            <label className="text-xs flex items-center gap-1 shrink-0">
                              <input
                                type="checkbox"
                                checked={row.required}
                                onChange={(e) => updateTableRow(rIdx, { required: e.target.checked })}
                                className="accent-olive"
                              />
                              Req
                            </label>
                            <button
                              type="button"
                              disabled={rIdx === 0}
                              onClick={() => moveTableRow(rIdx, -1)}
                              className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={rIdx === activeSection.rows.length - 1}
                              onClick={() => moveTableRow(rIdx, 1)}
                              className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeTableRow(rIdx)}
                              className="p-1 text-crimson hover:bg-crimson/10 rounded"
                              title="Remove row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Columns */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-ink">
                          Columns ({activeSection.columns.length})
                        </h4>
                        <button
                          type="button"
                          onClick={addTableColumn}
                          className="btn-secondary py-1 px-2.5 text-xs"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Column
                        </button>
                      </div>
                      {activeSection.columns.map((col, cIdx) => (
                        <div
                          key={col.id}
                          className="p-3 rounded bg-subtle border border-khakiborder space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={col.header}
                              onChange={(e) => updateTableColumn(cIdx, { header: e.target.value })}
                              className="input-field py-1.5 text-xs font-semibold flex-1"
                            />
                            <button
                              type="button"
                              disabled={cIdx === 0}
                              onClick={() => moveTableColumn(cIdx, -1)}
                              className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={cIdx === activeSection.columns.length - 1}
                              onClick={() => moveTableColumn(cIdx, 1)}
                              className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={activeSection.columns.length <= 1}
                              onClick={() => removeTableColumn(cIdx)}
                              className="p-1 text-crimson rounded disabled:opacity-30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <select
                              value={col.input_type}
                              onChange={(e) => {
                                const nextType = e.target.value as CellInputType;
                                const patch: Partial<TableColumnConfig> = { input_type: nextType };
                                if (
                                  nextType === 'dropdown' &&
                                  (!col.options || col.options.length === 0)
                                ) {
                                  patch.options = ['High', 'Moderate', 'Low'];
                                }
                                updateTableColumn(cIdx, patch);
                              }}
                              className="input-field py-1 text-xs w-40"
                            >
                              <option value="short_text">Short Text</option>
                              <option value="long_text">Multiline Text</option>
                              <option value="number">Number</option>
                              <option value="dropdown">Dropdown</option>
                            </select>
                            <label className="text-xs flex items-center gap-1.5 font-semibold text-ink">
                              <input
                                type="checkbox"
                                checked={col.required}
                                onChange={(e) =>
                                  updateTableColumn(cIdx, { required: e.target.checked })
                                }
                                className="accent-olive"
                              />
                              Required
                            </label>
                          </div>
                          {col.input_type === 'dropdown' && (
                            <input
                              type="text"
                              value={(col.options || []).join(', ')}
                              onChange={(e) =>
                                updateTableColumn(cIdx, {
                                  options: e.target.value
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                })
                              }
                              placeholder="Options separated by commas"
                              className="input-field py-1 text-xs"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* RATING_MATRIX Editor */}
              {activeSection.kind === 'RATING_MATRIX' && (
                <div className="pt-4 border-t border-khakiborder space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-ink">
                      1–5 Rating Parameters ({activeSection.parameters.length})
                    </h4>
                    <button
                      type="button"
                      onClick={addRatingParam}
                      className="btn-secondary py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Rating Parameter
                    </button>
                  </div>

                  {activeSection.parameters.map((param, pIdx) => (
                    <div
                      key={param.id}
                      className="p-3.5 rounded bg-subtle border border-khakiborder grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                    >
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          value={param.label}
                          onChange={(e) => updateRatingParam(pIdx, { label: e.target.value })}
                          placeholder="Parameter title"
                          className="input-field py-1.5 text-sm font-semibold"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <input
                          type="text"
                          value={param.description || ''}
                          onChange={(e) => updateRatingParam(pIdx, { description: e.target.value })}
                          placeholder="Short note (optional)"
                          className="input-field py-1.5 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-3 flex items-center justify-end gap-2">
                        <label className="text-xs flex items-center gap-1 font-semibold">
                          <input
                            type="checkbox"
                            checked={param.required}
                            onChange={(e) =>
                              updateRatingParam(pIdx, { required: e.target.checked })
                            }
                            className="accent-olive"
                          />
                          Req
                        </label>
                        <button
                          type="button"
                          disabled={pIdx === 0}
                          onClick={() => moveRatingParam(pIdx, -1)}
                          className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pIdx === activeSection.parameters.length - 1}
                          onClick={() => moveRatingParam(pIdx, 1)}
                          className="p-1 hover:bg-chrome rounded disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={activeSection.parameters.length <= 1}
                          onClick={() => removeRatingParam(pIdx)}
                          className="p-1 text-crimson rounded disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* ADD NEW SECTION MODAL */}
      <Modal
        open={addSectionOpen}
        onClose={() => setAddSectionOpen(false)}
        title="Add New Section to Form"
        subtitle="Choose what kind of section to add. You can reorder or edit it anytime."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleAddNewSection} className="space-y-4">
          <div>
            <label className="label-text">Section Heading *</label>
            <input
              type="text"
              required
              value={newSecTitle}
              onChange={(e) => setNewSecTitle(e.target.value)}
              placeholder="e.g., Ammunition / Logistics Compatibility"
              className="input-field"
            />
          </div>

          <div>
            <label className="label-text">Select Section Type *</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
              {[
                {
                  kind: 'FIELD_GROUP' as SectionKind,
                  title: 'Input Fields Group',
                  desc: 'Text boxes, numbers, dates, dropdowns, or radio choices',
                  icon: <ListChecks className="w-4 h-4 text-olive" />,
                },
                {
                  kind: 'LONG_TEXT' as SectionKind,
                  title: 'Written Remarks',
                  desc: 'Open paragraph box for detailed observations',
                  icon: <AlignLeft className="w-4 h-4 text-olive" />,
                },
                {
                  kind: 'DYNAMIC_TABLE' as SectionKind,
                  title: 'Configurable Table',
                  desc: 'Custom rows and columns matrix',
                  icon: <Table2 className="w-4 h-4 text-olive" />,
                },
                {
                  kind: 'RATING_MATRIX' as SectionKind,
                  title: '1–5 Rating Scale',
                  desc: 'Scored evaluation criteria from 1 (Lowest) to 5 (Highest)',
                  icon: <Star className="w-4 h-4 text-olive" />,
                },
              ].map((opt) => (
                <div
                  key={opt.kind}
                  onClick={() => setNewSecKind(opt.kind)}
                  className={`p-3.5 rounded-md border cursor-pointer transition-colors ${
                    newSecKind === opt.kind
                      ? 'bg-sage-bg border-olive ring-1 ring-olive'
                      : 'bg-subtle border-khakiborder hover:bg-chrome'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-sm text-ink">
                    {opt.icon}
                    {opt.title}
                  </div>
                  <p className="text-xs text-muted mt-1">{opt.desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="label-text">Short Instruction (Optional)</label>
            <input
              type="text"
              value={newSecDesc}
              onChange={(e) => setNewSecDesc(e.target.value)}
              placeholder="Guidance shown to users filling this section..."
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddSectionOpen(false)}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              <Plus className="w-4 h-4" />
              Add Section
            </button>
          </div>
        </form>
      </Modal>

      {/* Publish Version Modal */}
      <Modal
        open={publishModalOpen}
        onClose={() => setPublishModalOpen(false)}
        title="Publish Form Version"
        subtitle="Saves a permanent version snapshot for new distributions."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted bg-subtle p-3 rounded border border-khakiborder">
            New distributions will use this version. Ongoing distributions keep the version they
            started with.
          </p>
          <div>
            <label className="label-text">Change Summary (Optional)</label>
            <textarea
              rows={2}
              value={changeNotes}
              onChange={(e) => setChangeNotes(e.target.value)}
              placeholder="e.g., Added Logistics section and updated CCOR rows"
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button onClick={() => setPublishModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              onClick={handlePublishNewVersion}
              disabled={publishing}
              className="btn-primary"
            >
              {publishing ? 'Publishing...' : 'Publish Now'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Create New Template Modal */}
      <Modal
        open={createModalOpen}
        onClose={() => {
          setCreateModalOpen(false);
          setCopySourceId('');
        }}
        title="New Form"
        subtitle="Start fresh from the 7 standard sections, or replicate an existing form and tweak it."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateTemplate} className="space-y-4">
          <div>
            <label className="label-text">Start From / Copy Existing Form</label>
            <select
              value={copySourceId}
              onChange={(e) => setCopySourceId(e.target.value)}
              className="input-field"
            >
              <option value="">Default 7-Section Standard Blueprint</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  Copy from: {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-text">Form Name *</label>
            <input
              type="text"
              required
              minLength={3}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Artillery Equipment Assessment"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Description</label>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateModalOpen(false);
                setCopySourceId('');
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              {copySourceId ? 'Copy & Edit' : 'Create Form'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
