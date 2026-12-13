import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit3, Eye, FilePlus2, History, Power, Printer, Sliders, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError, downloadAuthenticatedReport } from '../../lib/api';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import {
  EmptyState,
  Modal,
  PageHeader,
  StatusBadge,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const FormTemplatesPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [historyModal, setHistoryModal] = useState<any | null>(null);
  const [previewSnapshot, setPreviewSnapshot] = useState<any | null>(null);
  const [renameTarget, setRenameTarget] = useState<any | null>(null);
  const [savingRename, setSavingRename] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sourceTemplateId, setSourceTemplateId] = useState('');

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: any[] }>('/form-templates');
      setTemplates(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load form templates.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTemplates();
  }, []);

  const toggleStatus = async (tmpl: any) => {
    const nextStatus = tmpl.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiRequest(`/form-templates/${tmpl.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      fetchTemplates();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to change template status.');
    }
  };

  const openVersionHistory = async (templateId: string) => {
    const detail = await apiRequest(`/form-templates/${templateId}`);
    setHistoryModal(detail);
  };

  const openVersionSnapshotPreview = async (versionId: string) => {
    const snap = await apiRequest(`/form-template-versions/${versionId}`);
    setPreviewSnapshot(snap);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget) return;
    setSavingRename(true);
    try {
      await apiRequest(`/form-templates/${renameTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: renameTarget.name,
          description: renameTarget.description || '',
        }),
      });
      setRenameTarget(null);
      fetchTemplates();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to rename form template.');
    } finally {
      setSavingRename(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/form-templates/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      fetchTemplates();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to delete form template.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await apiRequest('/form-templates', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          source_template_id: sourceTemplateId || null,
        }),
      });
      setCreateOpen(false);
      setName('');
      setDescription('');
      setSourceTemplateId('');
      navigate(`/super-admin/form-builder?templateId=${created.id}`);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to create template.');
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb={
          isSuperAdmin ? 'Super Admin • Forms' : 'Formation Admin • Assessment Forms'
        }
        title={isSuperAdmin ? 'Forms' : 'Assessment Forms'}
        description={
          isSuperAdmin
            ? 'Create, preview, rename, activate/deactivate assessment forms and manage published versions.'
            : 'Preview active assessment forms, inspect sections, and download printable black-and-white PDFs.'
        }
        actions={
          isSuperAdmin ? (
            <button
              onClick={() => {
                setSourceTemplateId('');
                setName('');
                setDescription('');
                setCreateOpen(true);
              }}
              className="btn-primary"
            >
              <FilePlus2 className="w-4 h-4" />
              Create New Form
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="mb-4 p-3 rounded bg-crimson/10 border border-crimson/40 text-sm text-crimson">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading templates...</div>
      ) : templates.length === 0 ? (
        <EmptyState
          title="No Forms Created Yet"
          description="Create your first equipment assessment form."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {templates.map((t) => (
            <div key={t.id} className="card-surface p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-muted">{t.code}</p>
                    <h3 className="text-base font-bold text-ink mt-0.5">{t.name}</h3>
                  </div>
                  <StatusBadge status={t.status} />
                </div>
                <p className="text-xs text-muted mt-2">
                  {t.description || 'Configurable 7-section assessment template.'}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2 p-3 rounded bg-subtle border border-khakiborder text-center">
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Latest Version</p>
                    <p className="text-sm font-bold text-ink mt-0.5">
                      {t.current_version_number ? `v${t.current_version_number}` : 'Unpublished'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Total Versions</p>
                    <p className="text-sm font-bold text-ink mt-0.5">{t.versions_count}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Distributions</p>
                    <p className="text-sm font-bold text-ink mt-0.5">{t.distributions_count}</p>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-khakiborder flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted">
                  Published: {formatDateTime(t.published_at)}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {t.current_published_version_id && (
                    <button
                      onClick={() => openVersionSnapshotPreview(t.current_published_version_id)}
                      className={isSuperAdmin ? 'btn-secondary py-1.5 px-3 text-xs' : 'btn-primary py-1.5 px-3 text-xs'}
                      title="Preview full form sections and fields"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview Form
                    </button>
                  )}
                  <button
                    onClick={() =>
                      downloadAuthenticatedReport(
                        `/form-templates/${t.id}/printable-pdf`,
                        `${t.code}_printable_form.pdf`
                      )
                    }
                    className="btn-secondary py-1.5 px-3 text-xs"
                    title="Download clean blank printable A4 PDF"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print PDF
                  </button>
                  {isSuperAdmin && (
                    <button
                      onClick={() => setRenameTarget({ ...t })}
                      className="btn-secondary py-1.5 px-3 text-xs"
                      title="Rename template or update description"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Rename
                    </button>
                  )}
                  <button
                    onClick={() => openVersionHistory(t.id)}
                    className="btn-secondary py-1.5 px-3 text-xs"
                  >
                    <History className="w-3.5 h-3.5" />
                    Versions
                  </button>
                  {isSuperAdmin && t.current_published_version_id && (
                    <button
                      onClick={() => toggleStatus(t)}
                      className="btn-secondary py-1.5 px-3 text-xs"
                    >
                      <Power className="w-3.5 h-3.5" />
                      {t.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                    </button>
                  )}
                  {isSuperAdmin && (
                    <>
                      <button
                        onClick={() => navigate(`/super-admin/form-builder?templateId=${t.id}`)}
                        className="btn-primary py-1.5 px-3 text-xs"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        Configure
                      </button>
                      <button
                        onClick={() => setDeleteTarget(t)}
                        disabled={t.distributions_count > 0}
                        title={
                          t.distributions_count > 0
                            ? `Cannot delete: linked to ${t.distributions_count} distribution(s). Deactivate instead.`
                            : 'Permanently delete unused form template'
                        }
                        className="p-1.5 rounded border border-crimson/40 text-crimson hover:bg-crimson hover:text-white transition-colors disabled:opacity-35 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-crimson"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Version History Modal */}
      <Modal
        open={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={`Version History — ${historyModal?.name || ''}`}
        subtitle="Published snapshots are immutable and permanently linked to their distributions."
        maxWidth="max-w-2xl"
      >
        {historyModal && (
          <div className="space-y-3">
            {historyModal.versions?.length === 0 ? (
              <p className="text-sm text-muted">No versions published yet.</p>
            ) : (
              historyModal.versions.map((v: any) => (
                <div
                  key={v.id}
                  className="p-3.5 rounded bg-subtle border border-khakiborder flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-olive text-white text-xs font-bold">
                        Version v{v.version_number}
                      </span>
                      {historyModal.current_published_version_id === v.id && (
                        <span className="text-xs font-semibold text-sage-text bg-sage-bg px-2 py-0.5 rounded border border-olive/30">
                          Current Active Version
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink mt-1.5">{v.change_notes || 'Published snapshot'}</p>
                    <p className="text-[11px] text-muted mt-0.5">
                      Published on {formatDateTime(v.published_at)}
                    </p>
                  </div>
                  <button
                    onClick={() => openVersionSnapshotPreview(v.id)}
                    className="btn-secondary py-1.5 px-3 text-xs shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Inspect Schema
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      {/* Immutable Snapshot Preview Modal */}
      <Modal
        open={Boolean(previewSnapshot)}
        onClose={() => setPreviewSnapshot(null)}
        title={`${previewSnapshot?.template_name || ''} — Immutable Version v${
          previewSnapshot?.version_number || ''
        }`}
        subtitle={`Published ${formatDateTime(previewSnapshot?.published_at)}`}
        maxWidth="max-w-4xl"
      >
        {previewSnapshot && (
          <DynamicFormRenderer schema={previewSnapshot.schema_json} value={{}} />
        )}
      </Modal>

      {/* Rename Template Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Form"
        subtitle="Updates the template title and description without affecting published version schemas."
        maxWidth="max-w-lg"
      >
        {renameTarget && (
          <form onSubmit={handleRenameSubmit} className="space-y-4">
            <div>
              <label className="label-text">Form Name *</label>
              <input
                type="text"
                required
                minLength={3}
                value={renameTarget.name}
                onChange={(e) => setRenameTarget({ ...renameTarget, name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Description</label>
              <textarea
                rows={3}
                value={renameTarget.description || ''}
                onChange={(e) =>
                  setRenameTarget({ ...renameTarget, description: e.target.value })
                }
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={savingRename} className="btn-primary">
                {savingRename ? 'Saving...' : 'Save Name'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Form"
        subtitle="This action permanently removes the unused template and its versions."
        maxWidth="max-w-md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-ink">
              Are you sure you want to permanently delete{' '}
              <strong className="text-crimson">{deleteTarget.name}</strong>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteTemplate}
                className="btn-danger"
              >
                <Trash2 className="w-4 h-4" />
                {deleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Duplicate Template Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setSourceTemplateId('');
        }}
        title={sourceTemplateId ? 'Copy Existing Form' : 'Create New Form'}
        subtitle={
          sourceTemplateId
            ? 'All sections, columns, and parameters will be copied — edit only what you need.'
            : 'Start fresh from the standard 7 sections, or copy an existing form.'
        }
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="label-text">Start From / Copy Existing Form</label>
            <select
              value={sourceTemplateId}
              onChange={(e) => setSourceTemplateId(e.target.value)}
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
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter template title"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Enter scope and notes..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setSourceTemplateId('');
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              {sourceTemplateId ? 'Duplicate & Configure' : 'Create & Configure'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
