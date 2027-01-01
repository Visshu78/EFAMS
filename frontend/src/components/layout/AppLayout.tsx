import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Database,
  FileSpreadsheet,
  FolderKanban,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  UserCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError } from '../../lib/api';
import { UserRole } from '../../types/models';
import { NotificationBell } from '../ui/NotificationBell';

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
        { label: 'Forms', to: '/super-admin/templates', icon: <FileSpreadsheet className="w-4 h-4" /> },
        { label: 'Distributions', to: '/super-admin/distributions', icon: <FolderKanban className="w-4 h-4" /> },
        { label: 'Equipment', to: '/super-admin/equipment', icon: <Boxes className="w-4 h-4" /> },
      ],
    },
    {
      heading: 'Administration',
      items: [
        { label: 'Admins', to: '/super-admin/admins', icon: <UserCog className="w-4 h-4" /> },
        { label: 'Activity Logs', to: '/super-admin/activity-logs', icon: <Activity className="w-4 h-4" /> },
        { label: 'Database', to: '/super-admin/database', icon: <Database className="w-4 h-4" /> },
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
        { label: 'Approvals', to: '/admin/approvals', icon: <ClipboardCheck className="w-4 h-4" /> },
        { label: 'Equipment', to: '/admin/equipment', icon: <Boxes className="w-4 h-4" /> },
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
        { label: 'My Forms', to: '/user/forms', icon: <ClipboardList className="w-4 h-4" /> },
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

  // 10-Minute Idle Session Timeout (warns at 9:00, auto-signs out at 10:00)
  const IDLE_LIMIT_MS = 10 * 60 * 1000;
  const WARN_BEFORE_MS = 60 * 1000;
  const lastActivityRef = useRef<number>(Date.now());
  const [idleSecondsLeft, setIdleSecondsLeft] = useState<number | null>(null);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);

  useEffect(() => {
    if (!user || user.role !== 'ADMIN') {
      setPendingApprovalsCount(0);
      return;
    }
    const fetchPendingCount = () => {
      apiRequest<{ items: any[] }>('/submissions?status=SUBMITTED')
        .then((res) => {
          const cnt = (res.items || []).filter((r) => r.approval_status !== 'APPROVED').length;
          setPendingApprovalsCount(cnt);
        })
        .catch(() => null);
    };
    fetchPendingCount();
    const interval = window.setInterval(fetchPendingCount, 10000);
    window.addEventListener('parakh:approvals-updated', fetchPendingCount);
    window.addEventListener('parakh:notifications-updated', fetchPendingCount);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('parakh:approvals-updated', fetchPendingCount);
      window.removeEventListener('parakh:notifications-updated', fetchPendingCount);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    lastActivityRef.current = Date.now();

    const markActive = () => {
      lastActivityRef.current = Date.now();
      setIdleSecondsLeft(null);
    };

    const events: (keyof WindowEventMap)[] = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    const timer = window.setInterval(async () => {
      const elapsed = Date.now() - lastActivityRef.current;
      const remaining = IDLE_LIMIT_MS - elapsed;
      if (remaining <= 0) {
        window.clearInterval(timer);
        await logout();
        navigate('/login?timeout=1', { replace: true });
      } else if (remaining <= WARN_BEFORE_MS) {
        setIdleSecondsLeft(Math.ceil(remaining / 1000));
      } else {
        setIdleSecondsLeft(null);
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      window.clearInterval(timer);
    };
  }, [user, logout, navigate]);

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
      setPwdError('New password must be at least 8 characters with uppercase, lowercase, number, and special character.');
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
                  placeholder="Upper, lower, number & special char"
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

  const userInitials = (user.full_name || user.username || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#242C1F] text-[#F4F2EC] border-r border-[#333D2C] shadow-lg">
      <div className="h-[72px] px-4 border-b border-white/10 flex items-center gap-3 shrink-0">
        <div className="w-11 h-11 rounded-lg bg-white/10 border border-white/15 p-1 flex items-center justify-center shrink-0">
          <img
            src="/assets/central-command-logo.webp"
            alt="Central Command Emblem"
            className="w-full h-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <p className="text-base font-extrabold text-white tracking-[0.14em] truncate">PARAKH</p>
          <p className="text-xs text-[#C8C3B3] truncate">HQ Central Command</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((grp) => (
          <div key={grp.heading}>
            <p className="px-3 mb-2 text-[10px] font-bold uppercase tracking-widest text-[#A7A292]">
              {grp.heading}
            </p>
            <div className="space-y-1">
              {grp.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-150 ${
                      isActive
                        ? 'bg-[#3F4A36] text-white shadow-sm border-l-2 border-l-gold'
                        : 'text-[#DDD8C8] hover:bg-white/10 hover:text-white'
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

      <div className="p-3 border-t border-white/10">
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-white/15 bg-white/5 text-[#F4F2EC] hover:bg-crimson hover:text-white hover:border-crimson transition-all duration-150"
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
        <aside className="hidden lg:block w-60 shrink-0 sticky top-[3px] h-[calc(100vh-3px)]">
          {renderSidebarContent()}
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-64 max-w-[85vw] h-full">{renderSidebarContent()}</div>
            <div className="flex-1 bg-ink/50 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-[72px] bg-surface/90 backdrop-blur-md border-b border-khakiborder/90 px-4 sm:px-6 sticky top-[3px] z-30 flex items-center justify-between gap-4 shadow-[0_1px_2px_rgba(27,33,24,0.03)] shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileOpen(!mobileOpen)}
                className="lg:hidden p-2 rounded-lg border border-khakiborder bg-surface text-ink"
                aria-label="Toggle Menu"
              >
                {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <img
                src="/assets/central-command-logo.webp"
                alt="Central Command Crest"
                className="w-9 h-9 object-contain lg:hidden shrink-0"
              />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-ink tracking-tight truncate">
                  <span className="lg:hidden font-extrabold tracking-wide mr-2">PARAKH</span>
                  <span className="hidden sm:inline text-ink/85">
                    Portal for Assessment, Review & Analysis of Key Hardware
                  </span>
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-3.5 shrink-0">
              {user.role === 'ADMIN' && (
                <button
                  type="button"
                  onClick={() => navigate('/admin/approvals')}
                  title="Pending Approvals"
                  aria-label="Pending Approvals"
                  className="relative w-10 h-10 rounded-xl border border-khakiborder bg-surface text-ink hover:bg-subtle transition-colors flex items-center justify-center"
                >
                  <ClipboardCheck className="w-5 h-5" />
                  {pendingApprovalsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-crimson text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                      {pendingApprovalsCount > 9 ? '9+' : pendingApprovalsCount}
                    </span>
                  )}
                </button>
              )}
              <NotificationBell />
              <span className="inline-flex items-center px-3.5 py-1.5 rounded-full text-sm font-semibold bg-sage-bg text-sage-text border border-olive/25">
                {user.role === 'USER' && user.parent_user_id ? 'Sub-User' : ROLE_LABELS[user.role]}
              </span>
              <div className="hidden md:flex items-center gap-3 pl-3.5 border-l border-khakiborder">
                <span className="w-10 h-10 rounded-full bg-olive text-white text-sm font-bold flex items-center justify-center shrink-0">
                  {userInitials}
                </span>
                <span className="text-[15px] font-semibold text-ink">
                  {user.full_name}
                </span>
              </div>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:px-8 lg:py-6 w-full">
            {idleSecondsLeft !== null && (
              <div className="mb-4 p-3.5 rounded-xl bg-crimson/10 border border-crimson/35 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-crimson">
                  Session inactivity warning: You will be automatically signed out in{' '}
                  <strong>{idleSecondsLeft}s</strong> for terminal security.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    lastActivityRef.current = Date.now();
                    setIdleSecondsLeft(null);
                  }}
                  className="btn-primary py-1.5 px-3 text-xs"
                >
                  Stay Signed In
                </button>
              </div>
            )}
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
};
