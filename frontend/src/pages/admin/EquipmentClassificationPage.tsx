import React, { useEffect, useState } from 'react';
import { Edit3, Layers, Plus, Power } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import {
  EmptyState,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/ui/SharedComponents';

export const EquipmentClassificationPage: React.FC = () => {
  const [categories, setCategories] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<any | null>(null);

  const loadCategories = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: any[] }>('/categories');
      setCategories(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/categories', {
        method: 'POST',
        body: JSON.stringify({ name, description }),
      });
      setCreateOpen(false);
      setName('');
      setDescription('');
      loadCategories();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to create classification.');
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await apiRequest(`/categories/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editing.name,
          description: editing.description,
          is_active: editing.is_active,
        }),
      });
      setEditing(null);
      loadCategories();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to update classification.');
    }
  };

  const toggleActive = async (cat: any) => {
    await apiRequest(`/categories/${cat.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: !cat.is_active }),
    });
    loadCategories();
  };

  return (
    <div>
      <PageHeader
        breadcrumb="Formation Admin • Equipment Taxonomy"
        title="Equipment Classifications"
        description="Define major equipment classes for your formation distributions and monitor category-wise feedback progress."
        actions={
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            <Plus className="w-4 h-4" />
            Create Classification
          </button>
        }
      />

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading classifications...
        </div>
      ) : categories.length === 0 ? (
        <EmptyState
          title="No Classifications Created"
          description="Create major equipment classifications (e.g., Communication, Surveillance, Mechanical) before creating distributions."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {categories.map((cat) => (
            <div key={cat.id} className="card-surface p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-olive shrink-0" />
                    <h3 className="text-base font-bold text-ink">{cat.name}</h3>
                  </div>
                  <StatusBadge status={cat.is_active ? 'ACTIVE' : 'INACTIVE'} />
                </div>
                <p className="text-xs text-muted mt-2">
                  {cat.description || 'Formation equipment classification.'}
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2 p-3 rounded bg-subtle border border-khakiborder text-center">
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Distributions</p>
                    <p className="text-sm font-bold text-ink mt-0.5">{cat.distributions_count}</p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Total Units</p>
                    <p className="text-sm font-bold text-ink mt-0.5">
                      {cat.total_equipment_quantity}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase text-muted font-semibold">Submitted</p>
                    <p className="text-sm font-bold text-olive mt-0.5">{cat.submitted_forms}</p>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-khakiborder flex justify-end gap-2">
                <button
                  onClick={() => setEditing({ ...cat })}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </button>
                <button
                  onClick={() => toggleActive(cat)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <Power className="w-3.5 h-3.5" />
                  {cat.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Equipment Classification"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="label-text">Classification Name *</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Surveillance Equipment"
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Scope of equipment items under this category..."
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Classification
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit Equipment Classification"
        maxWidth="max-w-md"
      >
        {editing && (
          <form onSubmit={handleEdit} className="space-y-4">
            <div>
              <label className="label-text">Classification Name *</label>
              <input
                type="text"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Description</label>
              <textarea
                rows={3}
                value={editing.description || ''}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
