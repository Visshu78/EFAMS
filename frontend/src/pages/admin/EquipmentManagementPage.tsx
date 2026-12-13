import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit3, ExternalLink, Search } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import {
  EmptyState,
  Modal,
  PageHeader,
  StatusBadge,
} from '../../components/ui/SharedComponents';

export const EquipmentManagementPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();

  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [editingItem, setEditingItem] = useState<any | null>(null);

  const loadItems = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set('category_id', categoryFilter);
      if (statusFilter) qs.set('status', statusFilter);
      if (search) qs.set('search', search);
      const res = await apiRequest<{ items: any[] }>(`/equipment-items?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [categoryFilter, statusFilter]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/categories')
      .then((r) => setCategories(r.items))
      .catch(() => null);
    if (!isSuperAdmin) {
      apiRequest<{ items: any[] }>('/users')
        .then((r) => setUsers(r.items.filter((u) => u.is_active)))
        .catch(() => null);
    }
  }, [isSuperAdmin]);

  const handleSaveItemMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    try {
      await apiRequest(`/equipment-items/${editingItem.equipment_item_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          serial_number: editingItem.serial_number || '',
          assigned_user_id: editingItem.assigned_user_id || undefined,
        }),
      });
      setEditingItem(null);
      loadItems();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Update failed.');
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb={isSuperAdmin ? 'Super Admin • Inventory Registry' : 'Formation Admin • Unit Registry'}
        title={isSuperAdmin ? 'Platform Equipment Overview' : 'Equipment Management'}
        description="Unit-level registry of distributed equipment items, serial numbers, assigned evaluators, and feedback status."
      />

      <div className="card-surface p-4 mb-5 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadItems()}
            placeholder="Search equipment name, identifier, or serial number..."
            className="input-field pl-9"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="input-field"
        >
          <option value="">All Classifications</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field"
        >
          <option value="">All Statuses</option>
          <option value="OUTSTANDING">Outstanding (Pending + Draft)</option>
          <option value="PENDING">PENDING</option>
          <option value="IN_PROGRESS">IN PROGRESS</option>
          <option value="SUBMITTED">SUBMITTED</option>
        </select>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading equipment units...
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No Equipment Units Found"
          description="Equipment items are automatically generated when distributions are created."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Equipment Identifier</th>
                <th className="py-3 px-4">Serial No.</th>
                <th className="py-3 px-4">Equipment & Category</th>
                <th className="py-3 px-4">Distribution</th>
                <th className="py-3 px-4">Assigned User</th>
                <th className="py-3 px-4">Feedback Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {items.map((it) => (
                <tr key={it.equipment_item_id} className="hover:bg-subtle/40">
                  <td className="py-2.5 px-4 font-mono font-bold text-ink">
                    {it.equipment_identifier}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-muted">
                    {it.serial_number || '—'}
                  </td>
                  <td className="py-2.5 px-4">
                    <p className="font-semibold text-ink">{it.equipment_name}</p>
                    <p className="text-xs text-muted">{it.category_name}</p>
                  </td>
                  <td className="py-2.5 px-4">
                    <button
                      onClick={() =>
                        navigate(
                          `${
                            isSuperAdmin ? '/super-admin/distributions' : '/admin/distributions'
                          }/${it.distribution_id}`
                        )
                      }
                      className="inline-flex items-center gap-1 font-mono text-xs font-bold text-olive underline"
                    >
                      {it.distribution_reference}
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </td>
                  <td className="py-2.5 px-4 text-xs">
                    {it.assigned_user_name ? (
                      <span className="font-semibold text-ink">{it.assigned_user_name}</span>
                    ) : (
                      <span className="text-crimson font-semibold">Unassigned</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusBadge status={it.form_status} />
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {!isSuperAdmin && it.form_status !== 'SUBMITTED' ? (
                      <button
                        onClick={() => setEditingItem({ ...it })}
                        className="btn-secondary py-1 px-2.5 text-xs"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit / Reassign
                      </button>
                    ) : (
                      <span className="text-xs text-muted">
                        {it.form_status === 'SUBMITTED' ? 'Locked' : 'View Only'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(editingItem)}
        onClose={() => setEditingItem(null)}
        title={`Update Equipment Unit — ${editingItem?.equipment_identifier || ''}`}
        subtitle="Record physical serial number or reassign user prior to submission."
        maxWidth="max-w-md"
      >
        {editingItem && (
          <form onSubmit={handleSaveItemMeta} className="space-y-4">
            <div>
              <label className="label-text">Physical Serial Number</label>
              <input
                type="text"
                value={editingItem.serial_number || ''}
                onChange={(e) =>
                  setEditingItem({ ...editingItem, serial_number: e.target.value })
                }
                placeholder="Enter manufacturer / ordnance serial no."
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="label-text">Assigned User</label>
              <select
                value={editingItem.assigned_user_id || ''}
                onChange={(e) =>
                  setEditingItem({ ...editingItem, assigned_user_id: e.target.value })
                }
                className="input-field"
              >
                <option value="">Select user...</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} (@{u.username})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingItem(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Unit Details
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
