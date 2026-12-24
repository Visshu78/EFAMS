import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Edit3, ExternalLink, FolderKanban, Search, Users } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import {
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
} from '../../components/ui/SharedComponents';

export const EquipmentManagementPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedEquipment, setSelectedEquipment] = useState<string | null>(
    searchParams.get('equipment')
  );
  const [viewMode, setViewMode] = useState<'hierarchy' | 'flat'>('hierarchy');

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
      apiRequest<{ items: any[] }>('/users?include_self=true')
        .then((r) =>
          setUsers(
            r.items
              .filter((u) => u.is_active)
              .map((u) => ({
                ...u,
                full_name: u.is_self
                  ? `${u.full_name} (Self — Admin)`
                  : u.parent_user_id
                    ? `${u.full_name} (Sub-User)`
                    : u.full_name,
              }))
          )
        )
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

  const equipmentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        equipment_name: string;
        classes: Set<string>;
        distributions: Map<
          string,
          {
            distribution_id: string;
            distribution_reference: string;
            distribution_name: string;
            items: any[];
            submitted: number;
          }
        >;
        people: Set<string>;
        total: number;
        submitted: number;
      }
    >();

    for (const it of items) {
      const eqName = it.equipment_name || 'Unnamed Equipment';
      if (!map.has(eqName)) {
        map.set(eqName, {
          equipment_name: eqName,
          classes: new Set<string>(),
          distributions: new Map(),
          people: new Set<string>(),
          total: 0,
          submitted: 0,
        });
      }
      const grp = map.get(eqName)!;
      if (it.category_name) grp.classes.add(it.category_name);
      if (it.assigned_user_name) grp.people.add(it.assigned_user_name);
      grp.total += 1;
      if (it.form_status === 'SUBMITTED') grp.submitted += 1;

      const dKey = it.distribution_id || 'unknown';
      if (!grp.distributions.has(dKey)) {
        grp.distributions.set(dKey, {
          distribution_id: dKey,
          distribution_reference: it.distribution_reference || '',
          distribution_name: it.distribution_name || it.distribution_reference || 'Distribution',
          items: [],
          submitted: 0,
        });
      }
      const dGrp = grp.distributions.get(dKey)!;
      dGrp.items.push(it);
      if (it.form_status === 'SUBMITTED') dGrp.submitted += 1;
    }

    return Array.from(map.values())
      .map((g) => ({
        equipment_name: g.equipment_name,
        class_label: Array.from(g.classes).join(', ') || '—',
        distributions: Array.from(g.distributions.values()),
        people_count: g.people.size,
        total: g.total,
        submitted: g.submitted,
        completion_percentage: g.total > 0 ? Math.round((g.submitted / g.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => a.equipment_name.localeCompare(b.equipment_name));
  }, [items]);

  const activeEquipmentGroup = useMemo(
    () =>
      selectedEquipment
        ? equipmentGroups.find((g) => g.equipment_name === selectedEquipment) || null
        : null,
    [equipmentGroups, selectedEquipment]
  );

  return (
    <div>
      <PageHeader
        breadcrumb={isSuperAdmin ? 'Super Admin • Inventory Registry' : 'Formation Admin • Unit Registry'}
        title={isSuperAdmin ? 'Platform Equipment Overview' : 'Equipment Management'}
        description="Browse by equipment name to view distributions and assigned evaluators, or switch to flat unit list."
        actions={
          <div className="inline-flex rounded-md border border-khakiborder bg-subtle p-0.5">
            {[
              { label: 'By Equipment', value: 'hierarchy' as const },
              { label: 'Flat List', value: 'flat' as const },
            ].map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => {
                  setViewMode(m.value);
                  if (m.value === 'flat') setSelectedEquipment(null);
                }}
                className={`px-3 py-1.5 rounded text-xs font-bold transition-colors ${
                  viewMode === m.value ? 'bg-olive text-white' : 'text-ink hover:bg-chrome'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        }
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
          <option value="">All Classes</option>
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
      ) : viewMode === 'hierarchy' ? (
        activeEquipmentGroup ? (
          /* Level 2: Selected Equipment -> Distributions & People Giving Feedback */
          <div className="space-y-5">
            <div className="card-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedEquipment(null)}
                  className="btn-secondary py-1.5 px-3 text-xs shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  All Equipment
                </button>
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {activeEquipmentGroup.equipment_name}
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    Class: {activeEquipmentGroup.class_label} •{' '}
                    {activeEquipmentGroup.distributions.length} Distribution(s) •{' '}
                    {activeEquipmentGroup.people_count} Assigned Evaluator(s)
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-56">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-muted font-semibold">Forms Completed</span>
                  <span className="font-bold text-ink tabular-nums">
                    {activeEquipmentGroup.submitted} / {activeEquipmentGroup.total}
                  </span>
                </div>
                <ProgressBar percentage={activeEquipmentGroup.completion_percentage} />
              </div>
            </div>

            {activeEquipmentGroup.distributions.map((dist) => {
              const distPct =
                dist.items.length > 0
                  ? Math.round((dist.submitted / dist.items.length) * 1000) / 10
                  : 0;
              return (
                <div key={dist.distribution_id} className="card-surface overflow-hidden">
                  <div className="bg-chrome px-4 py-3 border-b border-khakiborder flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <FolderKanban className="w-4 h-4 text-olive shrink-0" />
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `${
                                isSuperAdmin ? '/super-admin/distributions' : '/admin/distributions'
                              }/${dist.distribution_id}`
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-sm font-bold text-ink hover:text-olive"
                        >
                          <span>{dist.distribution_name}</span>
                          {dist.distribution_reference &&
                            dist.distribution_reference !== dist.distribution_name && (
                              <span className="font-mono text-xs font-normal text-muted">
                                ({dist.distribution_reference})
                              </span>
                            )}
                          <ExternalLink className="w-3.5 h-3.5 text-olive" />
                        </button>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-ink tabular-nums">
                      {dist.submitted} / {dist.items.length} Completed ({distPct}%)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[720px]">
                      <thead>
                        <tr className="bg-subtle/60 border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-muted">
                          <th className="py-2.5 px-4">Person Giving Feedback</th>
                          <th className="py-2.5 px-4">Equipment Identifier</th>
                          <th className="py-2.5 px-4">Serial No.</th>
                          <th className="py-2.5 px-4">Feedback Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-khakiborder text-sm">
                        {dist.items.map((it) => (
                          <tr key={it.equipment_item_id} className="hover:bg-subtle/40">
                            <td className="py-2.5 px-4 text-xs">
                              {it.assigned_user_name ? (
                                <span className="font-semibold text-ink">
                                  {it.assigned_user_name}
                                </span>
                              ) : (
                                <span className="text-crimson font-semibold">Unassigned</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono font-bold text-ink text-xs">
                              {it.equipment_identifier}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-xs text-muted">
                              {it.serial_number || '—'}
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
                </div>
              );
            })}
          </div>
        ) : (
          /* Level 1: Equipment Name List */
          <div className="card-surface overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                  <th className="py-3 px-4">Equipment Name</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Distributions</th>
                  <th className="py-3 px-4">People Giving Feedback</th>
                  <th className="py-3 px-4">Units (Completed / Total)</th>
                  <th className="py-3 px-4 w-44">Progress</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {equipmentGroups.map((grp) => (
                  <tr
                    key={grp.equipment_name}
                    onClick={() => setSelectedEquipment(grp.equipment_name)}
                    className="hover:bg-subtle/60 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4 font-bold text-ink hover:text-olive">
                      {grp.equipment_name}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-muted">{grp.class_label}</td>
                    <td className="py-3.5 px-4 font-semibold tabular-nums text-ink">
                      {grp.distributions.length}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <Users className="w-3.5 h-3.5 text-olive" />
                        {grp.people_count}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      <span className="font-bold text-ink">{grp.submitted}</span>
                      <span className="text-muted"> / {grp.total}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <ProgressBar percentage={grp.completion_percentage} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-olive">
                        Open
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Equipment Identifier</th>
                <th className="py-3 px-4">Serial No.</th>
                <th className="py-3 px-4">Equipment & Class</th>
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
