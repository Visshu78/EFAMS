import React, { useEffect, useState } from 'react';
import { Edit3, Eye, KeyRound, Power, Search, UserPlus } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import {
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const UserManagementPage: React.FC = () => {
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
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
      const qs = q ? `?search=${encodeURIComponent(q)}` : '';
      const res = await apiRequest<{ items: any[] }>(`/users${qs}`);
      setUsers(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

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

  return (
    <div>
      <PageHeader
        breadcrumb="Formation Admin • Field Evaluators"
        title="User Management"
        description="Create and manage field evaluator accounts owned exclusively by your formation."
        actions={
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            <UserPlus className="w-4 h-4" />
            Create User
          </button>
        }
      />

      <div className="card-surface p-4 mb-5 flex flex-col sm:flex-row gap-3">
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
          Search
        </button>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading users...</div>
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
                <th className="py-3 px-4">User / Unit</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Assigned Units</th>
                <th className="py-3 px-4">Submitted</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4 w-44">Completion</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-subtle/50">
                  <td className="py-3 px-4">
                    <p className="font-bold text-ink">{u.full_name}</p>
                    <p className="text-xs text-muted">
                      @{u.username} • {u.unit_designation || 'Field Unit'}
                    </p>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={u.is_active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {u.stats.assigned_forms}
                  </td>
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
                        title="View Assigned Equipment"
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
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
                    </div>
                  </td>
                </tr>
              ))}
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
              <label className="label-text">Initial Credential (min 8 chars) *</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="input-field"
              />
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
            <label className="label-text">New Password (min 8 chars) *</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input-field"
            />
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
