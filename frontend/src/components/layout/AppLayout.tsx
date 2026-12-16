import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  FolderKanban,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Sliders,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError } from '../../lib/api';
import { UserRole } from '../../types/models';

interface NavGroup {
  heading: string;
  items: { label: string; to: string; icon: React.ReactNode }[];
}

const GROUPED_NAV: Record<UserRole, NavGroup[]> = {
  SUPER_ADMIN: [
    {
      heading: 'Overview',
      items: [
        { label: 'Dashboard', to: '/super-admin/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
        { label: 'Analytics & Reports', to: '/super-admin/analytics', icon: <BarChart3 className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Forms & Operations',
      items: [
        { label: 'Edit Form', to: '/super-admin/form-builder', icon: <Sliders className="w-4 h-4" /> },
        { label: 'Forms', to: '/super-admin/templates', icon: <FileSpreadsheet className="w-4 h-4" /> },
        { label: 'Distributions', to: '/super-admin/distributions', icon: <FolderKanban className="w-4 h-4" /> },
        { label: 'Equipment', to: '/super-admin/equipment', icon: <Boxes className="w-4 h-4" /> },
        { label: 'Submissions', to: '/super-admin/submissions', icon: <ClipboardList className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Administration',
      items: [
        { label: 'Admins', to: '/super-admin/admins', icon: <UserCog className="w-4 h-4" /> },
        { label: 'Activity Logs', to: '/super-admin/activity-logs', icon: <Activity className="w-4 h-4" /> },
        { label: 'Profile', to: '/profile', icon: <UserCheck className="w-4 h-4" /> },
      ],
    },
  ],
  ADMIN: [
    {
      heading: 'Overview',
      items: [
        { label: 'Dashboard', to: '/admin/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
        { label: 'Analytics & Reports', to: '/admin/analytics', icon: <BarChart3 className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Operations',
      items: [
        { label: 'Forms', to: '/admin/templates', icon: <FileSpreadsheet className="w-4 h-4" /> },
        { label: 'My Forms', to: '/admin/my-forms', icon: <Clock className="w-4 h-4" /> },
        { label: 'Distributions', to: '/admin/distributions', icon: <FolderKanban className="w-4 h-4" /> },
        { label: 'Submissions', to: '/admin/submissions', icon: <ClipboardList className="w-4 h-4" /> },
        { label: 'Equipment Units', to: '/admin/equipment', icon: <Boxes className="w-4 h-4" /> },
        { label: 'Class', to: '/admin/classifications', icon: <Layers className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Management',
      items: [
        { label: 'Users', to: '/admin/users', icon: <Users className="w-4 h-4" /> },
        { label: 'Profile', to: '/profile', icon: <UserCheck className="w-4 h-4" /> },
      ],
    },
  ],
  USER: [
    {
      heading: 'My Evaluations',
      items: [
        { label: 'Dashboard', to: '/user/dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
        { label: 'Pending Forms', to: '/user/pending', icon: <Clock className="w-4 h-4" /> },
        { label: 'Completed Forms', to: '/user/completed', icon: <CheckCircle2 className="w-4 h-4" /> },
        { label: 'All Assigned Forms', to: '/user/forms', icon: <ClipboardList className="w-4 h-4" /> },
        { label: 'Sub-Users', to: '/user/sub-users', icon: <Users className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Account',
      items: [{ label: 'Profile', to: '/profile', icon: <UserCheck className="w-4 h-4" /> }],
    },
  ],
};

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  USER: 'User',
};

export const AppLayout: React.FC = () => {
  const { user, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Forced Password Change Gate (after temporary password reset)
  const [tempPwd, setTempPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  if (!user) return null;

  const groups = (GROUPED_NAV[user.role] || []).map((grp) => ({
    ...grp,
    items: grp.items.filter((item) => !(user.parent_user_id && item.to === '/user/sub-users')),
  }));

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleForcedPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    if (newPwd === tempPwd) {
      setPwdError('New password must be different from the temporary password.');
      return;
    }
    setChangingPwd(true);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: tempPwd,
          new_password: newPwd,
        }),
      });
      setTempPwd('');
      setNewPwd('');
      setConfirmPwd('');
      await refreshProfile();
    } catch (err) {
      setPwdError(err instanceof ApiError ? err.message : 'Unable to update password.');
    } finally {
      setChangingPwd(false);
    }
  };

  if (user.must_change_password) {
    return (
      <div className="min-h-screen flex flex-col bg-canvas text-ink">
        <div className="ceremonial-divider w-full" />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="card-surface w-full max-w-md overflow-hidden shadow-elevated">
            <div className="bg-chrome px-6 py-5 border-b border-khakiborder flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-crimson/10 border border-crimson/30 flex items-center justify-center text-crimson shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-ink">Set New Private Password</h1>
                <p className="text-xs text-muted">
                  Your account was reset with a temporary credential. Update it to continue.
                </p>
              </div>
            </div>
            <form onSubmit={handleForcedPasswordChange} className="p-6 space-y-4">
              {pwdError && (
                <div className="p-3 rounded bg-crimson/10 border border-crimson/40 text-xs font-semibold text-crimson">
                  {pwdError}
                </div>
              )}
              <div>
                <label className="label-text">Temporary Password *</label>
                <input
                  type="password"
                  required
                  value={tempPwd}
                  onChange={(e) => setTempPwd(e.target.value)}
                  placeholder="Enter temporary password provided by admin"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">New Private Password (min 8 chars) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  placeholder="Choose a strong new password"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Confirm New Password *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  placeholder="Re-enter new password"
                  className="input-field"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-2">
                <button type="button" onClick={handleLogout} className="btn-secondary text-xs">
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
                <button type="submit" disabled={changingPwd} className="btn-primary">
                  <Lock className="w-4 h-4" />
                  {changingPwd ? 'Updating...' : 'Update Password & Continue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-chrome border-r border-khakiborder">
      <div className="px-4 py-4 border-b border-khakiborder flex items-center gap-3">
        <img
          src="/assets/central-command-logo.webp"
          alt="Central Command Emblem"
          className="w-9 h-9 object-contain shrink-0"
        />
        <div className="min-w-0">
          <p className="text-sm font-bold text-ink truncate">EFAMS Portal</p>
          <p className="text-[11px] text-muted truncate">HQ Central Command</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp.heading}>
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-muted">
              {grp.heading}
            </p>
            <div className="space-y-0.5">
              {grp.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      isActive ? 'bg-olive text-white shadow-sm' : 'text-ink hover:bg-subtle'
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-khakiborder">
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs font-semibold border border-khakiborder bg-surface text-ink hover:bg-crimson hover:text-white hover:border-crimson transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <div className="ceremonial-divider w-full sticky top-0 z-40" />

      <div className="flex flex-1 min-h-0">
        <aside className="hidden lg:block w-60 shrink-0 sticky top-[2px] h-[calc(100vh-2px)]">
          {renderSidebarContent()}
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-64 max-w-[85vw] h-full">{renderSidebarContent()}</div>
            <div className="flex-1 bg-ink/50" onClick={() => setMobileOpen(false)} />
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0">
          <header className="bg-chrome border-b border-khakiborder px-4 sm:px-6 py-3 sticky top-[2px] z-30 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileOpen(!mobileOpen)}
                className="lg:hidden p-2 rounded border border-khakiborder bg-surface text-ink"
                aria-label="Toggle Menu"
              >
                {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <img
                src="/assets/central-command-logo.webp"
                alt="Central Command Crest"
                className="w-8 h-8 object-contain lg:hidden shrink-0"
              />
              <h2 className="text-sm sm:text-base font-bold text-ink truncate">
                Equipment Feedback & Assessment System
              </h2>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded text-xs font-semibold bg-sage-bg text-sage-text border border-olive/30">
                {user.role === 'USER' && user.parent_user_id ? 'Sub-User' : ROLE_LABELS[user.role]}
              </span>
              <span className="text-xs font-semibold text-ink hidden md:inline">
                {user.full_name}
              </span>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};
