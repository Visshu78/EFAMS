import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, CheckCircle2, Send } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { Modal, formatDateTime } from './SharedComponents';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: string;
  link_path?: string | null;
  is_read: boolean;
  sender_name: string;
  created_at: string;
}

interface TargetsResponse {
  can_send: boolean;
  can_broadcast_system: boolean;
  users: { id: string; username: string; full_name: string; role: string; unit_designation: string }[];
  distributions: { id: string; reference_code: string; equipment_name: string; pending_count: number }[];
  branches?: { id: string; full_name: string; username: string; unit_designation: string; member_count: number }[];
}

export const NotificationBell: React.FC = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [targets, setTargets] = useState<TargetsResponse | null>(null);

  // Send Notification / Reminder Modal state
  const [sendOpen, setSendOpen] = useState(false);
  const [scope, setScope] = useState<'USERS' | 'DISTRIBUTION_PENDING' | 'UNIT' | 'SYSTEM'>('USERS');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedDistId, setSelectedDistId] = useState('');
  const [selectedBranchAdminId, setSelectedBranchAdminId] = useState('');
  const [title, setTitle] = useState('Pending Feedback Reminder');
  const [message, setMessage] = useState(
    'Please complete and submit your assigned equipment feedback forms at the earliest.'
  );
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const fetchNotifications = async () => {
    try {
      const res = await apiRequest<{ unread_count: number; items: NotificationItem[] }>('/notifications?limit=30');
      setItems(res.items || []);
      setUnreadCount(res.unread_count || 0);
    } catch {
      // ignore background poll errors
    }
  };

  const fetchTargets = async () => {
    try {
      const res = await apiRequest<TargetsResponse>('/notifications/targets');
      setTargets(res);
    } catch {
      setTargets(null);
    }
  };

  useEffect(() => {
    fetchNotifications();
    fetchTargets();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    };
    const onCustomRefresh = () => {
      fetchNotifications();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('parakh:notifications-updated', onCustomRefresh);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    }, 4000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('parakh:notifications-updated', onCustomRefresh);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const handleClickItem = async (item: NotificationItem) => {
    if (!item.is_read) {
      try {
        await apiRequest(`/notifications/${item.id}/read`, { method: 'POST' });
        setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)));
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // ignore
      }
    }
    setOpen(false);
    if (item.link_path) {
      navigate(item.link_path);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  const openSendModal = () => {
    setOpen(false);
    setSendFeedback(null);
    fetchTargets();
    setSendOpen(true);
  };

  const toggleUserSelection = (uid: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    setSending(true);
    try {
      const res = await apiRequest<{ sent_count: number }>('/notifications/send', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          user_ids: scope === 'USERS' ? selectedUserIds : [],
          distribution_id: scope === 'DISTRIBUTION_PENDING' ? selectedDistId || null : null,
          branch_admin_id: scope === 'UNIT' ? selectedBranchAdminId || null : null,
          title,
          message,
        }),
      });
      setSelectedUserIds([]);
      setSendOpen(false);
      setSendFeedback(null);
      window.dispatchEvent(new Event('parakh:notifications-updated'));
      setToastMsg(`Reminder sent to ${res.sent_count} recipient${res.sent_count === 1 ? '' : 's'}.`);
      window.setTimeout(() => setToastMsg(null), 4000);
    } catch (err) {
      setSendFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to send notification.',
      });
    } finally {
      setSending(false);
    }
  };

  const filteredTargetUsers = (targets?.users || []).filter((u) => {
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      u.full_name.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.unit_designation.toLowerCase().includes(q)
    );
  });

  const categoryBadge = (cat: string) => {
    if (cat === 'ASSIGNMENT') return 'bg-sage-bg text-sage-text border-olive/25';
    if (cat === 'REMINDER') return 'bg-gold/15 text-ink border-gold/50';
    if (cat === 'PASSWORD_RESET') return 'bg-crimson/10 text-crimson border-crimson/30';
    return 'bg-chrome text-muted border-khakiborder';
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) fetchNotifications();
        }}
        className="relative w-10 h-10 rounded-xl border border-khakiborder bg-surface text-ink hover:bg-subtle transition-colors flex items-center justify-center"
        title="Notifications & Reminders"
        aria-label="Notifications"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-crimson text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-surface border border-khakiborder rounded-xl shadow-elevated z-50 overflow-hidden">
          <div className="px-4 py-3 bg-chrome border-b border-khakiborder flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-ink">
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-olive hover:underline"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark all read
                </button>
              )}
              {targets?.can_send && (
                <button
                  type="button"
                  onClick={openSendModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-olive text-white hover:bg-olive-hover transition-colors"
                >
                  <Send className="w-3 h-3" />
                  Send Reminder
                </button>
              )}
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-khakiborder">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted">
                No notifications yet.
              </div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleClickItem(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-subtle/70 transition-colors ${
                    n.is_read ? 'bg-surface' : 'bg-sage-bg/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-xs ${n.is_read ? 'font-semibold text-ink' : 'font-bold text-ink'}`}>
                      {!n.is_read && <span className="inline-block w-1.5 h-1.5 rounded-full bg-crimson mr-1.5 align-middle" />}
                      {n.title}
                    </p>
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border shrink-0 ${categoryBadge(n.category)}`}>
                      {n.category.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-muted mt-1 leading-relaxed">{n.message}</p>
                  <p className="text-[10px] text-muted/80 mt-1.5">
                    From {n.sender_name} • {formatDateTime(n.created_at)}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Send Notification / Reminder Modal */}
      <Modal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        title="Send Notification / Reminder"
        subtitle="Notify selected users, pending evaluators in a distribution, your unit, or the whole system."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSendSubmit} className="space-y-4">
          {sendFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs font-semibold ${
                sendFeedback.type === 'ok'
                  ? 'bg-sage-bg text-sage-text border-olive/30'
                  : 'bg-crimson/10 text-crimson border-crimson/40'
              }`}
            >
              {sendFeedback.text}
            </div>
          )}

          <div>
            <label className="label-text">Send To</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setScope('USERS')}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                  scope === 'USERS'
                    ? 'bg-olive text-white border-olive'
                    : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                }`}
              >
                Selected User(s)
              </button>
              {(targets?.distributions || []).length > 0 && (
                <button
                  type="button"
                  onClick={() => setScope('DISTRIBUTION_PENDING')}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                    scope === 'DISTRIBUTION_PENDING'
                      ? 'bg-olive text-white border-olive'
                      : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                  }`}
                >
                  Pending in Distribution
                </button>
              )}
              <button
                type="button"
                onClick={() => setScope('UNIT')}
                className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                  scope === 'UNIT'
                    ? 'bg-olive text-white border-olive'
                    : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                }`}
              >
                {(targets?.branches || []).length > 0
                  ? 'Specific Branch'
                  : `My Branch Users (${targets?.users.length || 0})`}
              </button>
              {targets?.can_broadcast_system && (
                <button
                  type="button"
                  onClick={() => setScope('SYSTEM')}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold border text-left transition-colors ${
                    scope === 'SYSTEM'
                      ? 'bg-olive text-white border-olive'
                      : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                  }`}
                >
                  Whole System (All)
                </button>
              )}
            </div>
          </div>

          {scope === 'USERS' && (
            <div>
              <label className="label-text">
                Select Recipients ({selectedUserIds.length} selected)
              </label>
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search user or formation..."
                className="input-field py-1.5 text-xs mb-2"
              />
              <div className="max-h-40 overflow-y-auto rounded-lg border border-khakiborder bg-white/70 divide-y divide-khakiborder">
                {filteredTargetUsers.map((u) => (
                  <label
                    key={u.id}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-subtle/60 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedUserIds.includes(u.id)}
                      onChange={() => toggleUserSelection(u.id)}
                      className="accent-olive w-3.5 h-3.5"
                    />
                    <span className="font-semibold text-ink">{u.full_name}</span>
                    <span className="text-muted">(@{u.username})</span>
                    <span className="ml-auto text-[10px] font-semibold uppercase text-muted">
                      {u.role.replace('_', ' ')}
                    </span>
                  </label>
                ))}
                {filteredTargetUsers.length === 0 && (
                  <p className="p-3 text-xs text-muted text-center">No matching recipients.</p>
                )}
              </div>
            </div>
          )}

          {scope === 'UNIT' && (targets?.branches || []).length > 0 && (
            <div>
              <label className="label-text">Select Branch (Admin + Users + Sub-Users)</label>
              <select
                required
                value={selectedBranchAdminId}
                onChange={(e) => setSelectedBranchAdminId(e.target.value)}
                className="input-field text-xs"
              >
                <option value="">Choose branch...</option>
                {(targets?.branches || []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.full_name}
                    {b.unit_designation ? ` — ${b.unit_designation}` : ''} ({b.member_count}{' '}
                    {b.member_count === 1 ? 'member' : 'members'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope === 'DISTRIBUTION_PENDING' && (
            <div>
              <label className="label-text">Select Distribution</label>
              <select
                required
                value={selectedDistId}
                onChange={(e) => setSelectedDistId(e.target.value)}
                className="input-field text-xs"
              >
                <option value="">Choose distribution...</option>
                {(targets?.distributions || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.reference_code} — {d.equipment_name} ({d.pending_count} pending)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="label-text">Title *</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="input-field text-xs"
            />
          </div>

          <div>
            <label className="label-text">Message *</label>
            <textarea
              required
              rows={3}
              minLength={2}
              maxLength={1500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="input-field text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSendOpen(false)} className="btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={sending} className="btn-primary text-xs">
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Sending...' : 'Send Notification'}
            </button>
          </div>
        </form>
      </Modal>

      {toastMsg &&
        createPortal(
          <div className="fixed bottom-5 right-5 z-[110] flex items-center gap-2.5 px-4 py-3 rounded-xl bg-olive text-white text-xs font-semibold shadow-elevated border border-gold/50">
            <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="ml-2 text-gold underline text-[11px]"
            >
              Close
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
