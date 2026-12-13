import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, X } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { formatDateTime, Modal } from './SharedComponents';

interface PasswordResetQueuePanelProps {
  targetRole?: 'ADMIN' | 'USER';
}

export const PasswordResetQueuePanel: React.FC<PasswordResetQueuePanelProps> = ({ targetRole }) => {
  const [requests, setRequests] = useState<any[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [issuedModal, setIssuedModal] = useState<{
    username: string;
    fullName: string;
    temporaryPassword: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadRequests = async () => {
    try {
      const qs = new URLSearchParams({ status_filter: 'PENDING' });
      if (targetRole) qs.set('target_role', targetRole);
      const res = await apiRequest<{ items: any[] }>(`/password-reset-requests?${qs.toString()}`);
      setRequests(res.items || []);
    } catch {
      // Silently ignore if role cannot access
    }
  };

  useEffect(() => {
    loadRequests();
  }, [targetRole]);

  const handleResolve = async (req: any, action: 'APPROVE' | 'REJECT') => {
    setResolvingId(req.id);
    try {
      const res = await apiRequest<{
        target_username: string;
        target_full_name: string;
        temporary_password?: string | null;
      }>(`/password-reset-requests/${req.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      await loadRequests();
      if (action === 'APPROVE' && res.temporary_password) {
        setCopied(false);
        setIssuedModal({
          username: res.target_username,
          fullName: res.target_full_name,
          temporaryPassword: res.temporary_password,
        });
      }
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to process reset request.');
    } finally {
      setResolvingId(null);
    }
  };

  const copyTempPassword = async () => {
    if (!issuedModal) return;
    try {
      await navigator.clipboard.writeText(issuedModal.temporaryPassword);
      setCopied(true);
    } catch {
      // Clipboard fallback not required
    }
  };

  return (
    <>
      {requests.length > 0 && (
        <div className="mb-5 rounded-lg border border-crimson/40 bg-crimson/5 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-crimson">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h3 className="text-sm font-bold">
                Pending Password Reset Requests ({requests.length})
              </h3>
            </div>
            <span className="text-xs text-muted">
              Approving generates a one-time temporary password & revokes active sessions.
            </span>
          </div>

          <div className="space-y-2">
            {requests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded bg-surface border border-khakiborder flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-ink">{req.full_name}</span>
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sage-bg text-sage-text border border-olive/30">
                      {req.requester_role === 'ADMIN' ? 'Admin' : 'User'}
                    </span>
                    <code className="text-xs px-1.5 py-0.5 rounded bg-subtle text-muted">
                      {req.username}
                    </code>
                    {req.unit_designation && (
                      <span className="text-xs text-muted">• {req.unit_designation}</span>
                    )}
                  </div>
                  {req.reason && (
                    <p className="text-xs text-ink mt-1">
                      <span className="font-semibold text-muted">Remark:</span> {req.reason}
                    </p>
                  )}
                  <p className="text-[11px] text-muted mt-0.5">
                    Requested: {formatDateTime(req.created_at)}
                    {req.contact_info ? ` • Contact: ${req.contact_info}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={resolvingId === req.id}
                    onClick={() => handleResolve(req, 'APPROVE')}
                    className="btn-primary py-1.5 px-3 text-xs"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {resolvingId === req.id ? 'Processing...' : 'Approve & Reset'}
                  </button>
                  <button
                    type="button"
                    disabled={resolvingId === req.id}
                    onClick={() => handleResolve(req, 'REJECT')}
                    className="btn-secondary py-1.5 px-3 text-xs text-crimson border-crimson/40 hover:bg-crimson/10"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* One-Time Temporary Password Display Modal */}
      <Modal
        open={Boolean(issuedModal)}
        onClose={() => setIssuedModal(null)}
        title="Temporary Password Issued"
        subtitle="Share this one-time credential securely via official channel. It will not be shown again."
        maxWidth="max-w-md"
      >
        {issuedModal && (
          <div className="space-y-4">
            <div className="p-3.5 rounded bg-subtle border border-khakiborder space-y-2">
              <div className="text-xs text-muted">
                Account:{' '}
                <strong className="text-ink">
                  {issuedModal.fullName} ({issuedModal.username})
                </strong>
              </div>
              <div className="flex items-center justify-between gap-2 bg-surface p-2.5 rounded border border-khakiborder">
                <code className="text-base font-bold tracking-wider text-ink select-all">
                  {issuedModal.temporaryPassword}
                </code>
                <button
                  type="button"
                  onClick={copyTempPassword}
                  className="btn-secondary py-1 px-2.5 text-xs"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-olive" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p className="text-xs text-muted">
              All previous sessions for this user have been revoked. On first login, the user will
              be forced to set a new private password before accessing the portal.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedModal(null)}
                className="btn-primary"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};
