import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit3, ExternalLink, KeyRound, Power, Search, UserPlus } from 'lucide-react';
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
  const [admins, setAdmins] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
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

  const fetchAdmins = async (q = search) => {
    setLoading(true);
    try {
      const params = q ? `?search=${encodeURIComponent(q)}` : '';
      const res = await apiRequest<{ items: any[] }>(`/admins${params}`);
      setAdmins(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdmins();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/admins', {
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
      setBanner('Admin account created successfully.');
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
            Create Admin Account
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

      <div className="card-surface p-4 mb-5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchAdmins(search)}
            placeholder="Search Admin by name, username, or formation..."
            className="input-field pl-9"
          />
        </div>
        <button onClick={() => fetchAdmins(search)} className="btn-secondary">
          Filter Admins
        </button>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading Admins...</div>
      ) : admins.length === 0 ? (
        <EmptyState
          title="No Admin Accounts Found"
          description="Create an Admin account to begin independent equipment distributions."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Admin Officer / Formation</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Users</th>
                <th className="py-3 px-4">Distributions</th>
                <th className="py-3 px-4">Forms (Sub / Total)</th>
                <th className="py-3 px-4 w-44">Completion</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {admins.map((adm) => (
                <tr key={adm.id} className="hover:bg-subtle/50">
                  <td className="py-3 px-4">
                    <p className="font-bold text-ink">{adm.full_name}</p>
                    <p className="text-xs text-muted">
                      @{adm.username} • {adm.unit_designation || 'Formation Admin'}
                    </p>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={adm.is_active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {adm.stats.users_count}
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {adm.stats.distributions_count}
                  </td>
                  <td className="py-3 px-4 tabular-nums">
                    <span className="font-bold text-ink">{adm.stats.submitted_forms}</span>
                    <span className="text-muted"> / {adm.stats.total_forms}</span>
                  </td>
                  <td className="py-3 px-4">
                    <ProgressBar percentage={adm.stats.completion_percentage} />
                  </td>
                  <td className="py-3 px-4 text-xs text-muted">{formatDate(adm.created_at)}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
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
                    </div>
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
        title="Provision New Formation Admin Account"
        subtitle="Each Admin operates in an isolated data scope with independent users and distributions."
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
              <label className="label-text">Initial Password (min 8 chars) *</label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Strong initial credential"
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Create Admin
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
