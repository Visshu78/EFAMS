import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, FolderPlus, Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import {
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDate,
} from '../../components/ui/SharedComponents';

interface AllocationRow {
  user_id: string;
  start_sequence: number;
  end_sequence: number;
}

export const DistributionsPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [distributions, setDistributions] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [admins, setAdmins] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);

  const [adminFilter, setAdminFilter] = useState(searchParams.get('adminId') || '');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Create Distribution Wizard State (Admin only)
  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [submitting, setSubmitting] = useState(false);
  const [distForm, setDistForm] = useState({
    distribution_name: '',
    equipment_name: '',
    equipment_category_id: '',
    equipment_description: '',
    total_quantity: 20,
    template_id: '',
    identifier_prefix: '',
    distribution_date: new Date().toISOString().slice(0, 10),
    remarks: '',
    save_as_draft: false,
    assignment_mode: 'single' as 'single' | 'ranges',
    default_user_id: '',
  });
  const [allocations, setAllocations] = useState<AllocationRow[]>([
    { user_id: '', start_sequence: 1, end_sequence: 20 },
  ]);

  const loadList = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (isSuperAdmin && adminFilter) qs.set('admin_id', adminFilter);
      if (categoryFilter) qs.set('category_id', categoryFilter);
      if (statusFilter) qs.set('status', statusFilter);
      if (search) qs.set('search', search);
      const res = await apiRequest<{ items: any[] }>(`/distributions?${qs.toString()}`);
      setDistributions(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadList();
  }, [adminFilter, categoryFilter, statusFilter]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/categories?active_only=true')
      .then((r) => {
        setCategories(r.items);
        if (r.items[0]) {
          setDistForm((prev) => ({ ...prev, equipment_category_id: r.items[0].id }));
        }
      })
      .catch(() => null);

    if (isSuperAdmin) {
      apiRequest<{ items: any[] }>('/admins')
        .then((r) => setAdmins(r.items))
        .catch(() => null);
    } else {
      apiRequest<{ items: any[] }>('/form-templates?active_only=true')
        .then((r) => {
          setTemplates(r.items);
          if (r.items[0]) {
            setDistForm((prev) => ({ ...prev, template_id: r.items[0].id }));
          }
        })
        .catch(() => null);

      apiRequest<{ items: any[] }>('/users?include_self=true')
        .then((r) => {
          const activeUsers = r.items
            .filter((u) => u.is_active)
            .map((u) => ({
              ...u,
              full_name: u.is_self
                ? `${u.full_name} (Self — Admin)`
                : u.parent_user_id
                  ? `${u.full_name} (Sub-User)`
                  : u.full_name,
            }));
          setUsers(activeUsers);
          if (activeUsers[0]) {
            setDistForm((prev) => ({ ...prev, default_user_id: activeUsers[0].id }));
            setAllocations([{ user_id: activeUsers[0].id, start_sequence: 1, end_sequence: 20 }]);
          }
        })
        .catch(() => null);
    }
  }, [isSuperAdmin]);

  const handleQuantityChange = (qty: number) => {
    const safeQty = Math.max(1, Math.min(5000, qty || 1));
    setDistForm({ ...distForm, total_quantity: safeQty });
    if (allocations.length === 1) {
      setAllocations([{ ...allocations[0], start_sequence: 1, end_sequence: safeQty }]);
    }
  };

  const addRangeRow = () => {
    const lastEnd = allocations[allocations.length - 1]?.end_sequence || 0;
    const nextStart = Math.min(distForm.total_quantity, lastEnd + 1);
    setAllocations([
      ...allocations,
      {
        user_id: users[0]?.id || '',
        start_sequence: nextStart,
        end_sequence: distForm.total_quantity,
      },
    ]);
  };

  const handleCreateDistribution = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload: any = {
        distribution_name: distForm.distribution_name,
        equipment_name: distForm.equipment_name,
        equipment_category_id: distForm.equipment_category_id,
        equipment_description: distForm.equipment_description,
        total_quantity: Number(distForm.total_quantity),
        template_id: distForm.template_id,
        identifier_prefix: distForm.identifier_prefix || undefined,
        distribution_date: distForm.distribution_date,
        remarks: distForm.remarks,
        save_as_draft: distForm.save_as_draft,
      };

      if (distForm.assignment_mode === 'single') {
        payload.default_user_id = distForm.default_user_id || undefined;
      } else {
        payload.allocations = allocations.filter((a) => a.user_id);
      }

      const created = await apiRequest('/distributions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCreateOpen(false);
      navigate(`/admin/distributions/${created.id}`);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to create distribution.');
    } finally {
      setSubmitting(false);
    }
  };

  const baseDetailRoute = isSuperAdmin ? '/super-admin/distributions' : '/admin/distributions';

  return (
    <div>
      <PageHeader
        breadcrumb={isSuperAdmin ? 'Super Admin • Global Monitoring' : 'Formation Admin • Distribution Workflow'}
        title={isSuperAdmin ? 'Platform Distribution Overview' : 'My Equipment Distributions'}
        description="Every distributed equipment unit generates an individual, trackable feedback form locked to its published template version."
        actions={
          !isSuperAdmin && (
            <button onClick={() => setCreateOpen(true)} className="btn-primary">
              <FolderPlus className="w-4 h-4" />
              Create Distribution
            </button>
          )
        }
      />

      {/* Filter Bar */}
      <div className="card-surface p-4 mb-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadList()}
            placeholder="Search reference, distribution, or equipment..."
            className="input-field pl-9"
          />
        </div>

        {isSuperAdmin && (
          <select
            value={adminFilter}
            onChange={(e) => setAdminFilter(e.target.value)}
            className="input-field"
          >
            <option value="">All Formation Admins</option>
            {admins.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}
              </option>
            ))}
          </select>
        )}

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
          <option value="DRAFT">DRAFT</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="IN_PROGRESS">IN PROGRESS</option>
          <option value="COMPLETED">COMPLETED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading distributions...
        </div>
      ) : distributions.length === 0 ? (
        <EmptyState
          title="No Distributions Found"
          description="Create a distribution to generate individual unit feedback forms."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[980px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Reference / Title</th>
                {isSuperAdmin && <th className="py-3 px-4">Admin</th>}
                <th className="py-3 px-4">Equipment & Class</th>
                <th className="py-3 px-4">Form</th>
                <th className="py-3 px-4">Qty</th>
                <th className="py-3 px-4">Submitted</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4 w-40">Progress</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {distributions.map((d) => {
                const eqBase = isSuperAdmin ? '/super-admin/equipment' : '/admin/equipment';
                const subBase = isSuperAdmin ? '/super-admin/submissions' : '/admin/submissions';
                const formRoute = isSuperAdmin ? '/super-admin/templates' : '/admin/templates';
                return (
                  <tr key={d.id} className="hover:bg-subtle/50">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => navigate(`${baseDetailRoute}/${d.id}`)}
                        className="text-left group"
                        title="Open distribution details"
                      >
                        <p className="font-mono text-xs font-bold text-olive group-hover:underline">
                          {d.reference_code}
                        </p>
                        <p className="font-bold text-ink group-hover:text-olive group-hover:underline">
                          {d.distribution_name}
                        </p>
                        <p className="text-[11px] text-muted">{formatDate(d.distribution_date)}</p>
                      </button>
                    </td>
                    {isSuperAdmin && (
                      <td className="py-3 px-4 text-xs">
                        <button
                          type="button"
                          onClick={() => navigate(`/super-admin/users?admin_id=${d.admin_id}`)}
                          className="text-left font-semibold text-ink hover:text-olive hover:underline"
                          title="View users and data distribution under this Admin"
                        >
                          {d.admin_name}
                        </button>
                      </td>
                    )}
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(`${eqBase}?equipment=${encodeURIComponent(d.equipment_name)}`)
                        }
                        className="text-left group"
                        title="View this equipment's distributions and evaluators"
                      >
                        <p className="font-semibold text-ink group-hover:text-olive group-hover:underline">
                          {d.equipment_name}
                        </p>
                        <p className="text-xs text-muted">{d.equipment_category_name}</p>
                      </button>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <button
                        type="button"
                        onClick={() => navigate(formRoute)}
                        className="text-left group"
                        title="Open Forms registry"
                      >
                        <span className="font-semibold text-ink group-hover:text-olive group-hover:underline">
                          v{d.template_version_number}
                        </span>
                        <p className="text-muted truncate max-w-[140px] group-hover:text-olive">
                          {d.template_name}
                        </p>
                      </button>
                    </td>
                    <td className="py-3 px-4 font-bold tabular-nums">{d.total_quantity}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `${subBase}?distribution_id=${d.id}&status=SUBMITTED&equipment=${encodeURIComponent(
                              d.equipment_name
                            )}`
                          )
                        }
                        className="font-bold text-olive underline tabular-nums hover:opacity-80"
                        title="View submitted feedback responses for this distribution"
                      >
                        {d.submitted_forms}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => navigate(`${baseDetailRoute}/${d.id}?status=OUTSTANDING`)}
                        className="font-bold text-crimson underline tabular-nums hover:opacity-80"
                        title="Click to inspect exact pending equipment items"
                      >
                        {d.pending_forms}
                      </button>
                    </td>
                    <td className="py-3 px-4">
                      <ProgressBar percentage={d.completion_percentage} />
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => navigate(`${baseDetailRoute}/${d.id}`)}
                        className="btn-secondary py-1.5 px-3 text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Open
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Distribution Modal (Admin) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Equipment Distribution & Generate Individual Forms"
        subtitle="Generates 1 individual equipment record + 1 individual feedback form per unit."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleCreateDistribution} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="label-text">Distribution Name / Reference Title *</label>
              <input
                type="text"
                required
                minLength={3}
                value={distForm.distribution_name}
                onChange={(e) => setDistForm({ ...distForm, distribution_name: e.target.value })}
                placeholder="e.g., Q4 Tactical Radio Field Exploitation — Batch II"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-text">Equipment Class *</label>
              <select
                required
                value={distForm.equipment_category_id}
                onChange={(e) =>
                  setDistForm({ ...distForm, equipment_category_id: e.target.value })
                }
                className="input-field"
              >
                <option value="">Select class...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-text">Equipment Name *</label>
              <input
                type="text"
                required
                value={distForm.equipment_name}
                onChange={(e) => setDistForm({ ...distForm, equipment_name: e.target.value })}
                placeholder="e.g., Manpack SDR Mk-II"
                className="input-field"
              />
            </div>

            <div>
              <label className="label-text">Total Equipment Quantity (Generates N Forms) *</label>
              <input
                type="number"
                required
                min={1}
                max={5000}
                value={distForm.total_quantity}
                onChange={(e) => handleQuantityChange(Number(e.target.value))}
                className="input-field font-bold"
              />
            </div>

            <div>
              <label className="label-text">Unit Identifier Prefix (Optional)</label>
              <input
                type="text"
                value={distForm.identifier_prefix}
                onChange={(e) => setDistForm({ ...distForm, identifier_prefix: e.target.value })}
                placeholder="e.g., SDR-MK2 (auto-generates #001..#N)"
                className="input-field font-mono"
              />
            </div>

            <div>
              <label className="label-text">Assessment Form *</label>
              <select
                required
                value={distForm.template_id}
                onChange={(e) => setDistForm({ ...distForm, template_id: e.target.value })}
                className="input-field"
              >
                <option value="">Select published template...</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} (v{t.current_version_number})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-text">Distribution Date *</label>
              <input
                type="date"
                required
                value={distForm.distribution_date}
                onChange={(e) => setDistForm({ ...distForm, distribution_date: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="label-text">Equipment Description / Remarks</label>
              <textarea
                rows={2}
                value={distForm.equipment_description}
                onChange={(e) =>
                  setDistForm({ ...distForm, equipment_description: e.target.value })
                }
                placeholder="Technical configuration, batch details, trial instructions..."
                className="input-field"
              />
            </div>
          </div>

          {/* Bulk Equipment-to-User Allocation Section */}
          <div className="p-4 rounded bg-subtle border border-khakiborder space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-ink">
                  Equipment-to-User Allocation ({distForm.total_quantity} Individual Forms)
                </h4>
                <p className="text-xs text-muted">
                  Allocate all units to one User or split ranges across multiple Users. You can also
                  reassign individual items later.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setDistForm({ ...distForm, assignment_mode: 'single' })}
                  className={`px-2.5 py-1 rounded border font-semibold ${
                    distForm.assignment_mode === 'single'
                      ? 'bg-olive text-white border-olive'
                      : 'bg-surface text-ink border-khakiborder'
                  }`}
                >
                  All to One User
                </button>
                <button
                  type="button"
                  onClick={() => setDistForm({ ...distForm, assignment_mode: 'ranges' })}
                  className={`px-2.5 py-1 rounded border font-semibold ${
                    distForm.assignment_mode === 'ranges'
                      ? 'bg-olive text-white border-olive'
                      : 'bg-surface text-ink border-khakiborder'
                  }`}
                >
                  Split by Item Ranges
                </button>
              </div>
            </div>

            {distForm.assignment_mode === 'single' ? (
              <div>
                <label className="label-text">Assign All {distForm.total_quantity} Units To</label>
                <select
                  value={distForm.default_user_id}
                  onChange={(e) => setDistForm({ ...distForm, default_user_id: e.target.value })}
                  className="input-field"
                >
                  <option value="">-- Leave Unassigned (Save as Draft) --</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} (@{u.username})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-2">
                {allocations.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-6">
                      <select
                        value={row.user_id}
                        onChange={(e) => {
                          const next = [...allocations];
                          next[idx] = { ...next[idx], user_id: e.target.value };
                          setAllocations(next);
                        }}
                        className="input-field py-1.5 text-xs"
                      >
                        <option value="">Select User...</option>
                        {users.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} (@{u.username})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <input
                        type="number"
                        min={1}
                        max={distForm.total_quantity}
                        value={row.start_sequence}
                        onChange={(e) => {
                          const next = [...allocations];
                          next[idx] = { ...next[idx], start_sequence: Number(e.target.value) };
                          setAllocations(next);
                        }}
                        placeholder="From #"
                        className="input-field py-1.5 text-xs"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        min={1}
                        max={distForm.total_quantity}
                        value={row.end_sequence}
                        onChange={(e) => {
                          const next = [...allocations];
                          next[idx] = { ...next[idx], end_sequence: Number(e.target.value) };
                          setAllocations(next);
                        }}
                        placeholder="To #"
                        className="input-field py-1.5 text-xs"
                      />
                    </div>
                    <div className="col-span-1 text-right">
                      <button
                        type="button"
                        disabled={allocations.length <= 1}
                        onClick={() => setAllocations(allocations.filter((_, i) => i !== idx))}
                        className="p-1.5 text-crimson disabled:opacity-30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={addRangeRow}
                  className="btn-secondary py-1 px-2.5 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Allocation Range
                </button>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold text-ink pt-1">
              <input
                type="checkbox"
                checked={distForm.save_as_draft}
                onChange={(e) => setDistForm({ ...distForm, save_as_draft: e.target.checked })}
                className="accent-olive"
              />
              Save distribution as DRAFT (users cannot see forms until activated)
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting
                ? 'Generating Individual Forms...'
                : `Confirm & Generate ${distForm.total_quantity} Individual Forms`}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
