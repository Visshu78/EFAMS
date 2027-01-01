import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Edit3, ExternalLink, KeyRound, Power, Search, UserPlus, Users } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import {
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDate,
} from '../../components/ui/SharedComponents';
import { PasswordResetQueuePanel } from '../../components/ui/PasswordResetQueuePanel';

export const AdminManagementPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [admins, setAdmins] = useState<any[]>([]);
  const [formations, setFormations] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [accountView, setAccountView] = useState<'ADMIN' | 'USER' | 'SUB_USER'>('ADMIN');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createType, setCreateType] = useState<'ADMIN' | 'USER' | 'SUB_USER'>('ADMIN');
  const [targetAdminId, setTargetAdminId] = useState('');
  const [parentUserId, setParentUserId] = useState('');
  const [candidateUsers, setCandidateUsers] = useState<any[]>([]);
  const [form, setForm] = useState({
    username: '',
    full_name: '',
    email: '',
    contact_info: '',
    unit_designation: '',
    password: '',
  });

  const [editAdmin, setEditAdmin] = useState<any | null>(null);
  const [resetAdmin, setResetAdmin] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const fetchAdmins = async (q = search, view = accountView) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set('search', q);
      if (view === 'ADMIN') {
        const res = await apiRequest<{ items: any[] }>(`/admins${params.size ? `?${params.toString()}` : ''}`);
        setAdmins(res.items);
      } else {
        const res = await apiRequest<{ items: any[] }>(`/users${params.size ? `?${params.toString()}` : ''}`);
        setAdmins(res.items.filter((row) => view === 'SUB_USER' ? Boolean(row.parent_user_id) : !row.parent_user_id));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdmins(search, accountView);
  }, [accountView]);

  useEffect(() => {
    if (searchParams.get('create') === 'USER') {
      setCreateType('USER');
      setCreateOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/admins').then((res) => setFormations(res.items)).catch(() => setFormations([]));
  }, []);

  useEffect(() => {
    if (!targetAdminId || createType === 'ADMIN') {
      setCandidateUsers([]);
      return;
    }
    apiRequest<{ items: any[] }>(`/users?admin_id=${encodeURIComponent(targetAdminId)}`)
      .then((res) => setCandidateUsers(res.items.filter((u) => !u.parent_user_id)))
      .catch(() => setCandidateUsers([]));
  }, [targetAdminId, createType]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const isAdminAccount = createType === 'ADMIN';
      await apiRequest(isAdminAccount ? '/admins' : '/users', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          ...(!isAdminAccount ? { admin_id: targetAdminId, parent_user_id: createType === 'SUB_USER' ? parentUserId : null } : {}),
        }),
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
      setCreateType('ADMIN');
      setParentUserId('');
      setBanner(`${createType === 'ADMIN' ? 'Admin' : createType === 'SUB_USER' ? 'Sub-User' : 'User'} account created successfully.`);
      fetchAdmins();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to create Admin.');
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAdmin) return;
    try {
      await apiRequest(`/admins/${editAdmin.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: editAdmin.full_name,
          email: editAdmin.email || '',
          contact_info: editAdmin.contact_info || '',
          unit_designation: editAdmin.unit_designation || '',
          is_active: editAdmin.is_active,
        }),
      });
      setEditAdmin(null);
      setBanner('Admin account updated.');
      fetchAdmins();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Failed to update Admin.');
    }
  };

  const toggleActive = async (adm: any) => {
    try {
      await apiRequest(`/admins/${adm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !adm.is_active }),
      });
      fetchAdmins();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Action failed.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetAdmin) return;
    try {
      await apiRequest(`/admins/${resetAdmin.id}/reset-credentials`, {
        method: 'POST',
        body: JSON.stringify({ new_password: newPassword }),
      });
      setResetAdmin(null);
      setNewPassword('');
      setBanner(`Credentials reset for ${resetAdmin.full_name}.`);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Password reset failed.');
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumb="Super Admin • Access & Formation Isolation"
        title="Admin Account Management"
        description="Provision independent formation Admin accounts, manage status, reset credentials, and inspect operational metrics."
        actions={
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            <UserPlus className="w-4 h-4" />
            Create Account
          </button>
        }
      />

      {banner && (
        <div className="mb-4 p-3 rounded bg-sage-bg text-sage-text border border-olive/30 text-sm font-medium flex justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <PasswordResetQueuePanel />

      <div className="mb-5 flex flex-col sm:flex-row gap-3">
        <select value={accountView} onChange={(e) => setAccountView(e.target.value as typeof accountView)} className="input-field sm:max-w-48">
          <option value="ADMIN">Admins</option>
          <option value="USER">Users</option>
          <option value="SUB_USER">Sub-Users</option>
        </select>
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchAdmins(search)}
            placeholder={`Search ${accountView === 'ADMIN' ? 'Admin' : accountView === 'SUB_USER' ? 'Sub-User' : 'User'} by name, username, or formation...`}
            className="input-field pl-9"
          />
        </div>
        <button onClick={() => fetchAdmins(search)} className="btn-secondary">
          Filter {accountView === 'ADMIN' ? 'Admins' : accountView === 'SUB_USER' ? 'Sub-Users' : 'Users'}
        </button>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading Admins...</div>
      ) : admins.length === 0 ? (
        <EmptyState
          title={`No ${accountView === 'ADMIN' ? 'Admin Accounts' : accountView === 'SUB_USER' ? 'Sub-Users' : 'Users'} Found`}
          description={accountView === 'ADMIN' ? 'Create an Admin account to begin independent equipment distributions.' : 'Create accounts from the account type selector.'}
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">{accountView === 'ADMIN' ? 'Admin / User' : accountView === 'SUB_USER' ? 'Sub-User' : 'User'}</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">{accountView === 'ADMIN' ? 'Users' : 'Parent'}</th>
                <th className="py-3 px-4">{accountView === 'ADMIN' ? 'Distributions' : 'Assigned Forms'}</th>
                <th className="py-3 px-4">Forms (Completed / Total)</th>
                <th className="py-3 px-4 w-44">Completion</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {admins.map((adm) => (
                <tr key={adm.id} className="hover:bg-subtle/50">
                  <td className="py-3 px-4">
                    {accountView === 'ADMIN' ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/super-admin/users?admin_id=${adm.id}`)}
                        className="text-left group"
                        title="View users and data distribution under this Admin"
                      >
                        <p className="font-bold text-ink group-hover:text-olive group-hover:underline">
                          {adm.full_name}
                        </p>
                        <p className="text-xs text-muted">
                          @{adm.username} • {adm.unit_designation || 'Formation Admin'}
                        </p>
                      </button>
                    ) : (
                      <>
                        <p className="font-bold text-ink">{adm.full_name}</p>
                        <p className="text-xs text-muted">
                          @{adm.username} • {adm.unit_designation || 'Field User'}
                        </p>
                      </>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={adm.is_active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {accountView === 'ADMIN' ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/super-admin/users?admin_id=${adm.id}`)}
                        className="inline-flex items-center gap-1.5 text-olive font-bold underline hover:opacity-80"
                        title="Click to view all users and their details under this Admin"
                      >
                        <Users className="w-3.5 h-3.5" />
                        {adm.stats.users_count}
                      </button>
                    ) : accountView === 'SUB_USER' ? (
                      adm.parent_user_name || '—'
                    ) : (
                      adm.owning_admin_name || '—'
                    )}
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {accountView === 'ADMIN' ? adm.stats.distributions_count : adm.stats.assigned_forms}
                  </td>
                  <td className="py-3 px-4 tabular-nums">
                    <span className="font-bold text-ink">{adm.stats.submitted_forms}</span>
                    <span className="text-muted"> / {accountView === 'ADMIN' ? adm.stats.total_forms : adm.stats.assigned_forms}</span>
                  </td>
                  <td className="py-3 px-4">
                    <ProgressBar percentage={adm.stats.completion_percentage} />
                  </td>
                  <td className="py-3 px-4 text-xs text-muted">{formatDate(adm.created_at)}</td>
                  <td className="py-3 px-4 text-right">
                    {accountView === 'ADMIN' ? <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => navigate(`/super-admin/users?admin_id=${adm.id}`)}
                        title="View Users under this Admin"
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                      >
                        <Users className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          navigate(`/super-admin/distributions?adminId=${adm.id}`)
                        }
                        title="View Admin Distributions"
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setEditAdmin({ ...adm })}
                        title="Edit Admin"
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setResetAdmin(adm)}
                        title="Reset Credentials"
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => toggleActive(adm)}
                        title={adm.is_active ? 'Deactivate Admin' : 'Activate Admin'}
                        className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-crimson"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </div> : <button onClick={() => navigate(`/super-admin/users?admin_id=${adm.created_by_admin_id}`)} title="View users in this Admin formation" className="p-1.5 rounded border border-khakiborder hover:bg-chrome text-ink"><Users className="w-3.5 h-3.5" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Admin Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={createType === 'ADMIN' ? 'Create Admin Account' : createType === 'SUB_USER' ? 'Create Sub-User Account' : 'Create User Account'}
        subtitle={createType === 'ADMIN' ? 'Each Admin operates in an isolated formation scope.' : 'Users belong to an Admin formation; Sub-Users also belong to a User.'}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="label-text">Account Type</label>
            <select value={createType} onChange={(e) => setCreateType(e.target.value as typeof createType)} className="input-field">
              <option value="ADMIN">Admin</option>
              <option value="USER">User</option>
              <option value="SUB_USER">Sub-User</option>
            </select>
          </div>
          {createType !== 'ADMIN' && <>
            <div>
              <label className="label-text">Admin formation *</label>
              <select required value={targetAdminId} onChange={(e) => { setTargetAdminId(e.target.value); setParentUserId(''); }} className="input-field">
                <option value="">Select an Admin</option>
                {formations.map((admin) => <option key={admin.id} value={admin.id}>{admin.full_name} · {admin.unit_designation || admin.username}</option>)}
              </select>
            </div>
            {createType === 'SUB_USER' && <div>
              <label className="label-text">Parent User *</label>
              <select required value={parentUserId} onChange={(e) => setParentUserId(e.target.value)} className="input-field">
                <option value="">Select a User</option>
                {candidateUsers.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.full_name} · @{candidate.username}</option>)}
              </select>
            </div>}
          </>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label-text">Full Name & Rank *</label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g., Col M.S. Verma"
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
                placeholder="e.g., admin_artillery"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Formation / Directorate</label>
              <input
                type="text"
                value={form.unit_designation}
                onChange={(e) => setForm({ ...form, unit_designation: e.target.value })}
                placeholder="e.g., Artillery Trials Wing"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Contact / ASCON</label>
              <input
                type="text"
                value={form.contact_info}
                onChange={(e) => setForm({ ...form, contact_info: e.target.value })}
                placeholder="e.g., ASCON 45102"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Official Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="officer@efams.army.mil"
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
              Create {createType === 'ADMIN' ? 'Admin' : createType === 'SUB_USER' ? 'Sub-User' : 'User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Admin Modal */}
      <Modal
        open={Boolean(editAdmin)}
        onClose={() => setEditAdmin(null)}
        title={`Edit Admin — ${editAdmin?.username || ''}`}
      >
        {editAdmin && (
          <form onSubmit={handleEditSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label-text">Full Name</label>
                <input
                  type="text"
                  required
                  value={editAdmin.full_name}
                  onChange={(e) => setEditAdmin({ ...editAdmin, full_name: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Formation / Directorate</label>
                <input
                  type="text"
                  value={editAdmin.unit_designation || ''}
                  onChange={(e) =>
                    setEditAdmin({ ...editAdmin, unit_designation: e.target.value })
                  }
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Email</label>
                <input
                  type="email"
                  value={editAdmin.email || ''}
                  onChange={(e) => setEditAdmin({ ...editAdmin, email: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Contact Info</label>
                <input
                  type="text"
                  value={editAdmin.contact_info || ''}
                  onChange={(e) => setEditAdmin({ ...editAdmin, contact_info: e.target.value })}
                  className="input-field"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={editAdmin.is_active}
                onChange={(e) => setEditAdmin({ ...editAdmin, is_active: e.target.checked })}
                className="accent-olive"
              />
              Account Active
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditAdmin(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reset Admin Credentials Modal */}
      <Modal
        open={Boolean(resetAdmin)}
        onClose={() => setResetAdmin(null)}
        title={`Reset Credentials — ${resetAdmin?.full_name || ''}`}
        subtitle="Revokes all active sessions for this Admin immediately."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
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
            <button type="button" onClick={() => setResetAdmin(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-danger">
              Reset Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
