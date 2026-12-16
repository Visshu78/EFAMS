import React, { useEffect, useState } from 'react';
import { RefreshCw, Trash2 } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  EmptyState,
  PageHeader,
  formatDateTime,
} from '../components/ui/SharedComponents';

const ACTION_LABELS: Record<string, string> = {
  AUTH_LOGIN_SUCCESS: 'Signed in to portal',
  AUTH_LOGIN_FAILED: 'Failed sign-in attempt',
  AUTH_LOGOUT: 'Signed out',
  ADMIN_CREATED: 'Created Admin account',
  ADMIN_UPDATED: 'Updated Admin account',
  ADMIN_CREDENTIALS_RESET: 'Reset Admin password',
  USER_CREATED: 'Created User account',
  USER_UPDATED: 'Updated User account',
  USER_CREDENTIALS_RESET: 'Reset User password',
  FORM_TEMPLATE_CREATED: 'Created new form',
  FORM_TEMPLATE_UPDATED: 'Saved form draft',
  FORM_TEMPLATE_PUBLISHED: 'Published form version',
  CATEGORY_CREATED: 'Created equipment class',
  CATEGORY_UPDATED: 'Updated equipment class',
  DISTRIBUTION_CREATED: 'Created equipment distribution',
  DISTRIBUTION_STATUS_CHANGED: 'Updated distribution status',
  EQUIPMENT_BULK_ASSIGNED: 'Assigned equipment units to user',
  FEEDBACK_SUBMITTED: 'Submitted locked equipment feedback',
  PASSWORD_CHANGED: 'Changed account password',
};

function summarizeLogMeta(meta: Record<string, any> | undefined): string {
  if (!meta) return '—';
  if (meta.equipment_name && meta.total_quantity) {
    return `${meta.equipment_name} (${meta.total_quantity} units)`;
  }
  if (meta.template_name && meta.version_number) {
    return `${meta.template_name} — v${meta.version_number}`;
  }
  if (meta.equipment_identifier) {
    return `Unit ${meta.equipment_identifier}`;
  }
  if (meta.reassigned_count) {
    return `${meta.reassigned_count} unit(s) → @${meta.assigned_to_username || 'user'}`;
  }
  if (meta.full_name) {
    return `${meta.full_name} (@${meta.username || ''})`;
  }
  if (meta.name) {
    return meta.name;
  }
  return 'Recorded';
}

export const ActivityLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const q = actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : '';
      const res = await apiRequest<{ items: any[] }>(`/activity-logs${q}`);
      setLogs(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [actionFilter]);

  return (
    <div>
      <PageHeader
        breadcrumb="System Audit Trail"
        title="System Activity Logs"
        description="Immutable chronological record of authentication, template versioning, distributions, and locked submissions."
        actions={
          <button onClick={loadLogs} className="btn-secondary">
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
        }
      />

      <div className="card-surface p-4 mb-5 flex flex-wrap items-center gap-3">
        <label className="text-xs font-bold uppercase text-muted">Filter by Event:</label>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="input-field max-w-xs"
        >
          <option value="">All Audited Events</option>
          <option value="AUTH_LOGIN_SUCCESS">AUTH_LOGIN_SUCCESS</option>
          <option value="AUTH_LOGIN_FAILED">AUTH_LOGIN_FAILED</option>
          <option value="ADMIN_CREATED">ADMIN_CREATED</option>
          <option value="USER_CREATED">USER_CREATED</option>
          <option value="FORM_TEMPLATE_PUBLISHED">FORM_TEMPLATE_PUBLISHED</option>
          <option value="DISTRIBUTION_CREATED">DISTRIBUTION_CREATED</option>
          <option value="EQUIPMENT_BULK_ASSIGNED">EQUIPMENT_BULK_ASSIGNED</option>
          <option value="FEEDBACK_SUBMITTED">FEEDBACK_SUBMITTED</option>
        </select>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading audit logs...</div>
      ) : logs.length === 0 ? (
        <EmptyState title="No Activity Logs" description="No matching events recorded." />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[860px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-subtle/40">
                  <td className="py-2.5 px-4 text-xs text-muted whitespace-nowrap">
                    {formatDateTime(l.created_at)}
                  </td>
                  <td className="py-2.5 px-4">
                    <p className="font-semibold text-ink">{l.actor_name}</p>
                    <p className="text-xs text-muted">@{l.actor_username}</p>
                  </td>
                  <td className="py-2.5 px-4 text-xs font-semibold text-muted">
                    {l.actor_role || '—'}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-ink">
                    {ACTION_LABELS[l.action] || l.action.replace(/_/g, ' ')}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-muted">{l.entity_type}</td>
                  <td className="py-2.5 px-4 text-xs text-muted">
                    {summarizeLogMeta(l.metadata_json)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [contactInfo, setContactInfo] = useState(user?.contact_info || '');
  const [unitDesignation, setUnitDesignation] = useState(user?.unit_designation || '');
  const [sessions, setSessions] = useState<any[]>([]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadSessions = () => {
    apiRequest<any[]>('/auth/sessions')
      .then(setSessions)
      .catch(() => null);
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName,
          contact_info: contactInfo,
          unit_designation: unitDesignation,
        }),
      });
      await refreshProfile();
      setMsg({ type: 'ok', text: 'Profile updated successfully.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof ApiError ? err.message : 'Update failed.' });
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (newPassword.length < 8) {
      setMsg({ type: 'err', text: 'New password must be at least 8 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMsg({ type: 'err', text: 'New password and retyped password do not match.' });
      return;
    }
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      loadSessions();
      setMsg({ type: 'ok', text: 'Password updated and other active sessions revoked.' });
    } catch (err) {
      setMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Password update failed.',
      });
    }
  };

  const revokeSession = async (id: string) => {
    await apiRequest(`/auth/sessions/${id}`, { method: 'DELETE' });
    loadSessions();
  };

  return (
    <div>
      <PageHeader
        breadcrumb="Account & Credential Hygiene"
        title="Officer / User Profile & Active Sessions"
        description="Manage personal service metadata, rotate password credentials, and audit active login sessions."
      />

      {msg && (
        <div
          className={`mb-5 p-3 rounded border text-sm font-medium ${
            msg.type === 'ok'
              ? 'bg-sage-bg text-sage-text border-olive/30'
              : 'bg-crimson/10 text-crimson border-crimson/40'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleProfileSave} className="card-surface p-5 space-y-4">
          <h3 className="text-base font-bold text-ink pb-2 border-b border-khakiborder">
            Service Details
          </h3>
          <div>
            <label className="label-text">Username (Immutable)</label>
            <input type="text" disabled value={user?.username || ''} className="input-field opacity-70" />
          </div>
          <div>
            <label className="label-text">Full Name & Rank</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Unit / Formation Designation</label>
            <input
              type="text"
              value={unitDesignation}
              onChange={(e) => setUnitDesignation(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Contact / ASCON</label>
            <input
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              className="input-field"
            />
          </div>
          <button type="submit" className="btn-primary">
            Save Profile Details
          </button>
        </form>

        <div className="space-y-6">
          <form onSubmit={handlePasswordChange} className="card-surface p-5 space-y-4">
            <h3 className="text-base font-bold text-ink pb-2 border-b border-khakiborder">
              Change Password
            </h3>
            <div>
              <label className="label-text">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">New Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Retype New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="input-field"
              />
              {confirmPassword && newPassword !== confirmPassword && (
                <p className="text-xs text-crimson mt-1">Passwords do not match.</p>
              )}
            </div>
            <button
              type="submit"
              disabled={Boolean(confirmPassword && newPassword !== confirmPassword)}
              className="btn-primary disabled:opacity-50"
            >
              Update Password
            </button>
          </form>

          <div className="card-surface p-5 space-y-3">
            <h3 className="text-base font-bold text-ink pb-2 border-b border-khakiborder">
              Active Authenticated Sessions ({sessions.length})
            </h3>
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-3 rounded bg-subtle border border-khakiborder flex items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-ink">
                    IP: {s.ip_address || 'local'} {s.is_current && '(Current Session)'}
                  </p>
                  <p className="text-muted truncate max-w-xs">{s.user_agent || 'Browser Client'}</p>
                  <p className="text-muted mt-0.5">Created: {formatDateTime(s.created_at)}</p>
                </div>
                {!s.is_current && (
                  <button
                    onClick={() => revokeSession(s.id)}
                    className="p-1.5 rounded text-crimson hover:bg-crimson/10"
                    title="Revoke Session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
