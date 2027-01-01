import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  CornerDownRight,
  Edit3,
  Eye,
  KeyRound,
  Power,
  Search,
  UserPlus,
} from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  EmptyState,
  KpiCard,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const UserManagementPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const isSuperAdmin = currentUser?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const adminId = searchParams.get('admin_id');
  const [users, setUsers] = useState<any[]>([]);
  const [adminInfo, setAdminInfo] = useState<any | null>(null);
  const [selectedParentUser, setSelectedParentUser] = useState<any | null>(null);
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'USER' | 'SUB_USER'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [form, setForm] = useState({
    username: '',
    full_name: '',
    email: '',
    contact_info: '',
    unit_designation: '',
    password: '',
  });

  const [editUser, setEditUser] = useState<any | null>(null);
  const [resetUser, setResetUser] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [detailModal, setDetailModal] = useState<any | null>(null);

  const loadUsers = async (q = search) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (isSuperAdmin && adminId) params.set('admin_id', adminId);
      const qs = params.size ? `?${params.toString()}` : '';
      const res = await apiRequest<{ items: any[] }>(`/users${qs}`);
      setUsers(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedParentUser(null);
    loadUsers();
    if (isSuperAdmin && adminId) {
      apiRequest<{ items: any[] }>('/admins')
        .then((res) => setAdminInfo(res.items.find((a) => a.id === adminId) || null))
        .catch(() => setAdminInfo(null));
    } else {
      setAdminInfo(null);
    }
  }, [adminId, isSuperAdmin]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setCreateOpen(false);
      setForm({
        username: '',
        full_name: '',
        email: '',
        contact_info: '',
        unit_designation: '',
        password: '',
      });
      loadUsers();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to create user.');
    }
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    try {
      await apiRequest(`/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: editUser.full_name,
          email: editUser.email || '',
          contact_info: editUser.contact_info || '',
          unit_designation: editUser.unit_designation || '',
          is_active: editUser.is_active,
        }),
      });
      setEditUser(null);
      loadUsers();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to update user.');
    }
  };

  const toggleActive = async (u: any) => {
    await apiRequest(`/users/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: !u.is_active }),
    });
    loadUsers();
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    try {
      await apiRequest(`/users/${resetUser.id}/reset-credentials`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      });
      setResetUser(null);
      setNewPassword('');
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to reset credentials.');
    }
  };

  const openUserAssignments = async (userId: string) => {
    const data = await apiRequest(`/users/${userId}`);
    setDetailModal(data);
  };

  const subUserCount = users.filter((u) => Boolean(u.parent_user_id)).length;
  const directUserCount = users.length - subUserCount;
  const totalAssigned = users.reduce((acc, u) => acc + (u.stats?.assigned_forms || 0), 0);
  const totalSubmitted = users.reduce((acc, u) => acc + (u.stats?.submitted_forms || 0), 0);
  const totalPending = users.reduce((acc, u) => acc + (u.stats?.pending_forms || 0), 0);

  // Build strict hierarchy: Admin -> Top-Level Users -> Sub-Users under each User
  const { topUsers, subUsersByParent, orphanSubUsers } = useMemo(() => {
    const parents = users.filter((u) => !u.parent_user_id);
    const parentIdSet = new Set(parents.map((p) => p.id));
    const byParent: Record<string, any[]> = {};
    const orphans: any[] = [];
    for (const u of users) {
      if (u.parent_user_id) {
        if (parentIdSet.has(u.parent_user_id)) {
          if (!byParent[u.parent_user_id]) byParent[u.parent_user_id] = [];
          byParent[u.parent_user_id].push(u);
        } else {
          orphans.push(u);
        }
      }
    }
    return { topUsers: parents, subUsersByParent: byParent, orphanSubUsers: orphans };
  }, [users]);

  const activeSubUsers = selectedParentUser
    ? subUsersByParent[selectedParentUser.id] || []
    : [];

  const renderUserRow = (u: any, isSubUserRow: boolean, childSubs: any[] = []) => {
    return (
      <tr
        key={u.id}
        className={isSubUserRow ? 'bg-subtle/35 hover:bg-subtle/60' : 'hover:bg-subtle/50'}
      >
        <td className="py-3 px-4">
          <div className="flex items-start gap-2">
            {isSubUserRow && <CornerDownRight className="w-4 h-4 text-olive shrink-0 mt-0.5" />}
            <div>
              {isSubUserRow ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-ink">{u.full_name}</p>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sage-bg text-sage-text border border-olive/30">
                    Sub-User
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelectedParentUser(u)}
                  className="text-left group"
                  title="Click to view Sub-Users under this User"
                >
                  <p className="font-bold text-ink group-hover:text-olive group-hover:underline">
                    {u.full_name}
                  </p>
                </button>
              )}
              <p className="text-xs text-muted">
                @{u.username} • {u.unit_designation || 'Field Unit'}
                {u.contact_info ? ` • ${u.contact_info}` : ''}
              </p>
            </div>
          </div>
        </td>
        {!selectedParentUser && (
          <td className="py-3 px-4">
            {!isSubUserRow ? (
              <button
                type="button"
                onClick={() => setSelectedParentUser(u)}
                className="inline-flex items-center gap-1 text-xs font-bold text-olive underline hover:opacity-80"
                title="View Sub-Users under this User"
              >
                {childSubs.length} Sub-User{childSubs.length === 1 ? '' : 's'}
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="text-xs font-semibold text-ink">{u.parent_user_name || '—'}</span>
            )}
          </td>
        )}
        <td className="py-3 px-4">
          <StatusBadge status={u.is_active ? 'ACTIVE' : 'INACTIVE'} />
        </td>
        <td className="py-3 px-4 font-semibold tabular-nums">{u.stats.assigned_forms}</td>
        <td className="py-3 px-4 font-semibold text-olive tabular-nums">
          {u.stats.submitted_forms}
        </td>
        <td className="py-3 px-4 font-semibold text-crimson tabular-nums">
          {u.stats.pending_forms}
        </td>
        <td className="py-3 px-4">
          <ProgressBar percentage={u.stats.completion_percentage} />
        </td>
        <td className="py-3 px-4 text-right">
          <div className="inline-flex items-center gap-1.5">
            <button
              onClick={() => openUserAssignments(u.id)}
              title="View Assigned Equipment & Data Distribution"
              className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
            {!isSuperAdmin && (
              <>
                <button
                  onClick={() => setEditUser({ ...u })}
                  title="Edit User"
                  className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setResetUser(u)}
                  title="Reset Credentials"
                  className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => toggleActive(u)}
                  title={u.is_active ? 'Deactivate' : 'Activate'}
                  className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-crimson"
                >
                  <Power className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div>
      {selectedParentUser ? (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setSelectedParentUser(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Users{adminInfo ? ` under ${adminInfo.full_name}` : ''}
          </button>
        </div>
      ) : isSuperAdmin ? (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => navigate('/super-admin/admins')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Admins
          </button>
        </div>
      ) : null}

      <PageHeader
        breadcrumb={
          selectedParentUser
            ? `${adminInfo ? `${adminInfo.full_name} • ` : ''}${selectedParentUser.full_name} • Sub-Users`
            : isSuperAdmin
              ? `Super Admin • Formation Users${adminInfo?.unit_designation ? ` • ${adminInfo.unit_designation}` : ''}`
              : 'Formation Admin • Field Evaluators'
        }
        title={
          selectedParentUser
            ? `Sub-Users under ${selectedParentUser.full_name}`
            : isSuperAdmin
              ? adminInfo
                ? `Users under ${adminInfo.full_name}`
                : 'Users under Admin'
              : 'User Management'
        }
        description={
          selectedParentUser
            ? `Sub-Users reporting to ${selectedParentUser.full_name} (@${selectedParentUser.username}).`
            : isSuperAdmin
              ? 'Click any User to view their Sub-Users, or click the Eye icon to view assigned equipment.'
              : 'Click any User to view their Sub-Users, or manage field evaluator accounts.'
        }
        actions={
          !isSuperAdmin ? (
            <button onClick={() => setCreateOpen(true)} className="btn-primary">
              <UserPlus className="w-4 h-4" />
              Create User
            </button>
          ) : undefined
        }
      />

      {!selectedParentUser && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <KpiCard
            label="Total Users"
            value={users.length}
            subtext={`${directUserCount} User(s) • ${subUserCount} Sub-User(s)`}
          />
          <KpiCard label="Assigned Forms" value={totalAssigned} />
          <KpiCard label="Completed Forms" value={totalSubmitted} accent="olive" />
          <KpiCard label="Pending Forms" value={totalPending} accent="crimson" />
        </div>
      )}

      <div className="mb-5 flex flex-col sm:flex-row gap-3">
        {!selectedParentUser && (
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | 'USER' | 'SUB_USER')}
            className="input-field sm:max-w-44"
          >
            <option value="ALL">All (Users)</option>
            <option value="USER">Users Only</option>
            <option value="SUB_USER">Sub-Users Only</option>
          </select>
        )}
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadUsers(search)}
            placeholder="Search by full name, username, or unit..."
            className="input-field pl-9"
          />
        </div>
        <button onClick={() => loadUsers(search)} className="btn-secondary">
          Filter {roleFilter === 'SUB_USER' ? 'Sub-Users' : 'Users'}
        </button>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading users...</div>
      ) : selectedParentUser ? (
        activeSubUsers.length === 0 ? (
          <EmptyState
            title={`No Sub-Users under ${selectedParentUser.full_name}`}
            description="Super Admin can add Sub-Users under this User from Admins → Create Account."
          />
        ) : (
          <div className="card-surface overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                  <th className="py-3 px-4">Sub-User / Unit</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assigned Units</th>
                  <th className="py-3 px-4">Completed</th>
                  <th className="py-3 px-4">Pending</th>
                  <th className="py-3 px-4 w-44">Completion</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {activeSubUsers.map((su) => renderUserRow(su, true))}
              </tbody>
            </table>
          </div>
        )
      ) : users.length === 0 ? (
        <EmptyState
          title="No Users Created Yet"
          description="Create user accounts so you can assign equipment feedback forms during distribution."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">
                  {roleFilter === 'SUB_USER' ? 'Sub-User / Unit' : 'User / Unit'}
                </th>
                <th className="py-3 px-4">
                  {roleFilter === 'SUB_USER' ? 'Parent User' : 'Sub-Users'}
                </th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Assigned Units</th>
                <th className="py-3 px-4">Completed</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4 w-44">Completion</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {roleFilter === 'SUB_USER' ? (
                users
                  .filter((u) => Boolean(u.parent_user_id))
                  .map((su) => renderUserRow(su, true))
              ) : (
                <>
                  {topUsers.map((u) => renderUserRow(u, false, subUsersByParent[u.id] || []))}
                  {roleFilter === 'ALL' && orphanSubUsers.map((su) => renderUserRow(su, true))}
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Formation User Account"
        subtitle="User will only view and fill equipment forms assigned to them."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-text">Full Name & Rank *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g., Capt R.K. Singh"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Username *</label>
              <input
                type="text"
                required
                minLength={3}
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="e.g., capt_rksingh"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Sub-Unit / Detachment</label>
              <input
                type="text"
                value={form.unit_designation}
                onChange={(e) => setForm({ ...form, unit_designation: e.target.value })}
                placeholder="e.g., 4th Battalion Detachment"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Contact Information</label>
              <input
                type="text"
                value={form.contact_info}
                onChange={(e) => setForm({ ...form, contact_info: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Email (Optional)</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Initial Password (min 4 chars) *</label>
              <input
                type="password"
                required
                minLength={4}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Simple temporary password"
                className="input-field"
              />
              <p className="text-[11px] text-muted mt-1">
                Simple password allowed — they will be required to set a strong password on first sign-in.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create User
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title={`Edit User — ${editUser?.username || ''}`}
      >
        {editUser && (
          <form onSubmit={handleEdit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-text">Full Name</label>
                <input
                  type="text"
                  required
                  value={editUser.full_name}
                  onChange={(e) => setEditUser({ ...editUser, full_name: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Sub-Unit</label>
                <input
                  type="text"
                  value={editUser.unit_designation || ''}
                  onChange={(e) =>
                    setEditUser({ ...editUser, unit_designation: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Email</label>
                <input
                  type="email"
                  value={editUser.email || ''}
                  onChange={(e) => setEditUser({ ...editUser, email: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Contact Info</label>
                <input
                  type="text"
                  value={editUser.contact_info || ''}
                  onChange={(e) => setEditUser({ ...editUser, contact_info: e.target.value })}
                  className="input-field"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditUser(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset Credentials Modal */}
      <Modal
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        title={`Reset User Password — ${resetUser?.full_name || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReset} className="space-y-4">
          <div>
            <label className="label-text">Temporary Password (min 4 chars) *</label>
            <input
              type="password"
              required
              minLength={4}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Simple temporary password"
              className="input-field"
            />
            <p className="text-[11px] text-muted mt-1">
              They will be prompted to set a strong private password on next sign-in.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResetUser(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-danger">
              Reset Password
            </button>
          </div>
        </form>
      </Modal>

      {/* Assigned Equipment Inspector Modal */}
      <Modal
        open={Boolean(detailModal)}
        onClose={() => setDetailModal(null)}
        title={`Assigned Equipment — ${detailModal?.user?.full_name || ''}`}
        subtitle={`Total Assigned Forms: ${detailModal?.assignments?.length || 0}`}
        maxWidth="max-w-3xl"
      >
        {detailModal && (
          <div className="space-y-3">
            {detailModal.assignments.length === 0 ? (
              <p className="text-sm text-muted">No equipment items assigned yet.</p>
            ) : (
              <div className="overflow-x-auto border border-khakiborder rounded">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-chrome border-b border-khakiborder font-bold uppercase">
                    <tr>
                      <th className="py-2.5 px-3">Equipment Identifier</th>
                      <th className="py-2.5 px-3">Equipment Name</th>
                      <th className="py-2.5 px-3">Distribution</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Submitted At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khakiborder">
                    {detailModal.assignments.map((a: any) => (
                      <tr key={a.feedback_form_id}>
                        <td className="py-2 px-3 font-mono font-semibold">
                          {a.equipment_identifier}
                        </td>
                        <td className="py-2 px-3">{a.equipment_name}</td>
                        <td className="py-2 px-3 font-mono">{a.distribution_reference}</td>
                        <td className="py-2 px-3">
                          <StatusBadge status={a.status} />
                        </td>
                        <td className="py-2 px-3 text-muted">{formatDateTime(a.submitted_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
