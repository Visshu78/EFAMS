import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Bell, CheckSquare, Eye, Search, UserCheck } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import {
  ConfirmActionModal,
  KpiCard,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDate,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const DistributionDetailPage: React.FC = () => {
  const { distributionId } = useParams<{ distributionId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const navigate = useNavigate();

  const [detail, setDetail] = useState<any | null>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [userFilter, setUserFilter] = useState('');
  const [searchItem, setSearchItem] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Bulk Reassignment Modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkMode, setBulkMode] = useState<'selected' | 'range'>('selected');
  const [targetUserId, setTargetUserId] = useState('');
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(10);

  // View Submitted Response Modal
  const [submissionView, setSubmissionView] = useState<any | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [inlineReviewModal, setInlineReviewModal] = useState<{
    formId: string;
    decision: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [remindOpen, setRemindOpen] = useState(false);
  const [remindMsg, setRemindMsg] = useState('');
  const [reminding, setReminding] = useState(false);
  const [remindBanner, setRemindBanner] = useState<string | null>(null);

  const loadDetail = async () => {
    if (!distributionId) return;
    const qs = new URLSearchParams();
    if (statusFilter) qs.set('item_status', statusFilter);
    if (userFilter) qs.set('assigned_user_id', userFilter);
    if (searchItem) qs.set('search_item', searchItem);
    const data = await apiRequest(`/distributions/${distributionId}?${qs.toString()}`);
    setDetail(data);
    setSelectedIds([]);
  };

  useEffect(() => {
    loadDetail();
  }, [distributionId, statusFilter, userFilter]);

  useEffect(() => {
    if (isAdmin) {
      apiRequest<{ items: any[] }>('/users?include_self=true')
        .then((r) => {
          const active = r.items
            .filter((u) => u.is_active)
            .map((u) => ({
              ...u,
              full_name: u.is_self
                ? `${u.full_name} (Self — Admin)`
                : u.parent_user_id
                  ? `${u.full_name} (Sub-User)`
                  : u.full_name,
            }));
          setUsers(active);
          if (active[0]) setTargetUserId(active[0].id);
        })
        .catch(() => null);
    }
  }, [isAdmin]);

  const toggleItemSelection = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllUnsubmittedVisible = () => {
    if (!detail) return;
    const eligible = detail.items
      .filter((i: any) => i.form_status !== 'SUBMITTED')
      .map((i: any) => i.equipment_item_id);
    if (selectedIds.length === eligible.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligible);
    }
  };

  const handleBulkAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!distributionId || !targetUserId) return;
    try {
      const payload =
        bulkMode === 'selected'
          ? { user_id: targetUserId, equipment_item_ids: selectedIds }
          : { user_id: targetUserId, start_sequence: rangeStart, end_sequence: rangeEnd };

      await apiRequest(`/distributions/${distributionId}/bulk-assign`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setBulkOpen(false);
      loadDetail();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Bulk assignment failed.');
    }
  };

  const handleActivateOrCancel = async (nextStatus: 'ACTIVE' | 'CANCELLED') => {
    if (!distributionId) return;
    try {
      await apiRequest(`/distributions/${distributionId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      loadDetail();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to update distribution status.');
    }
  };

  const inspectSubmission = async (formId: string) => {
    setReviewRemarks('');
    const rec = await apiRequest(`/submissions/${formId}`);
    setSubmissionView(rec);
  };

  const handleInlineReview = (formId: string, decision: 'APPROVE' | 'REJECT') => {
    setInlineReviewModal({ formId, decision });
  };

  const confirmInlineReview = async (remarks: string) => {
    if (!inlineReviewModal) return;
    setReviewing(true);
    try {
      await apiRequest(`/submissions/${inlineReviewModal.formId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision: inlineReviewModal.decision,
          remarks: remarks || null,
        }),
      });
      setInlineReviewModal(null);
      loadDetail();
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const handleReviewSubmission = async (decision: 'APPROVE' | 'REJECT') => {
    if (!submissionView?.feedback_form_id) return;
    if (decision === 'REJECT' && !reviewRemarks.trim()) {
      alert('Please enter a short reason before rejecting so the user knows what to revise.');
      return;
    }
    setReviewing(true);
    try {
      await apiRequest(`/submissions/${submissionView.feedback_form_id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks: reviewRemarks.trim() || null }),
      });
      setSubmissionView(null);
      setReviewRemarks('');
      loadDetail();
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to review submission.');
    } finally {
      setReviewing(false);
    }
  };

  const handleSendPendingReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!distributionId || !detail) return;
    setReminding(true);
    try {
      const res = await apiRequest<{ sent_count: number }>('/notifications/send', {
        method: 'POST',
        body: JSON.stringify({
          scope: 'DISTRIBUTION_PENDING',
          distribution_id: distributionId,
          title: `Reminder: ${detail.equipment_name} (${detail.reference_code})`,
          message:
            remindMsg.trim() ||
            `Please complete and submit your pending feedback forms for ${detail.equipment_name} (${detail.reference_code}).`,
        }),
      });
      setRemindOpen(false);
      setRemindMsg('');
      setRemindBanner(`Reminder sent to ${res.sent_count} pending evaluator(s).`);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Unable to send reminder.');
    } finally {
      setReminding(false);
    }
  };

  if (!detail) {
    return <div className="card-surface p-8 text-center text-sm text-muted">Loading distribution...</div>;
  }

  return (
    <div>
      <div className="mb-3">
        <button
          onClick={() =>
            navigate(isAdmin ? '/admin/distributions' : '/super-admin/distributions')
          }
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Distributions
        </button>
      </div>

      <PageHeader
        breadcrumb={`${detail.reference_code} • ${detail.equipment_category_name}`}
        title={detail.distribution_name}
        description={`Equipment: ${detail.equipment_name} • Locked to ${detail.template_name} (v${detail.template_version_number}) • Distributed ${formatDate(detail.distribution_date)}`}
        actions={
          <>
            <StatusBadge status={detail.status} />
            {(detail.pending_count ?? 0) > 0 && (
              <button
                onClick={() => {
                  setRemindMsg(
                    `Please complete and submit your pending feedback for ${detail.equipment_name} (${detail.reference_code}).`
                  );
                  setRemindOpen(true);
                }}
                className="btn-secondary text-xs"
              >
                <Bell className="w-3.5 h-3.5" />
                Remind Pending
              </button>
            )}
            {isAdmin && detail.status === 'DRAFT' && (
              <button
                onClick={() => handleActivateOrCancel('ACTIVE')}
                className="btn-primary"
              >
                Activate Distribution
              </button>
            )}
            {isAdmin && detail.status !== 'CANCELLED' && detail.status !== 'COMPLETED' && (
              <button
                onClick={() => {
                  setBulkMode(selectedIds.length > 0 ? 'selected' : 'range');
                  setRangeEnd(detail.total_quantity);
                  setBulkOpen(true);
                }}
                className="btn-secondary"
              >
                <UserCheck className="w-4 h-4" />
                Bulk / Range Assign
              </button>
            )}
          </>
        }
      />

      {/* Distribution KPIs — Click Pending to filter outstanding items (PRD §8.6) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        <KpiCard
          label="Total Equipment Units"
          value={detail.total_quantity}
          subtext={`${detail.total_generated_forms} Individual Forms`}
          onClick={() => {
            setStatusFilter('');
            setSearchParams({});
          }}
        />
        <KpiCard
          label="Submitted Forms"
          value={detail.submitted_forms}
          subtext="Locked & Verified"
          onClick={() => {
            setStatusFilter('SUBMITTED');
            setSearchParams({ status: 'SUBMITTED' });
          }}
        />
        <KpiCard
          label="Outstanding / Pending"
          value={detail.pending_forms}
          subtext="Click to filter pending items"
          accent="crimson"
          onClick={() => {
            setStatusFilter('OUTSTANDING');
            setSearchParams({ status: 'OUTSTANDING' });
          }}
        />
        <KpiCard
          label="In Progress Drafts"
          value={detail.in_progress_forms}
          accent="gold"
          onClick={() => {
            setStatusFilter('IN_PROGRESS');
            setSearchParams({ status: 'IN_PROGRESS' });
          }}
        />
        <div className="card-surface p-4 flex flex-col justify-between">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Completion Rate
          </p>
          <p className="text-2xl font-bold text-ink mt-1">{detail.completion_percentage}%</p>
          <ProgressBar percentage={detail.completion_percentage} showLabel={false} />
        </div>
      </div>

      {/* User Allocation Summary Chips */}
      <div className="card-surface p-4 mb-5">
        <p className="text-xs font-bold uppercase tracking-wider text-muted mb-2.5">
          Assigned User Progress Breakdown
        </p>
        <div className="flex flex-wrap gap-2.5">
          {detail.user_allocations.map((ua: any) => (
            <button
              key={ua.user_id || 'unassigned'}
              onClick={() => setUserFilter(userFilter === ua.user_id ? '' : ua.user_id || '')}
              className={`px-3 py-2 rounded border text-left text-xs transition-colors ${
                userFilter && userFilter === ua.user_id
                  ? 'bg-sage-bg border-olive text-sage-text'
                  : 'bg-subtle border-khakiborder text-ink hover:bg-chrome'
              }`}
            >
              <p className="font-bold">{ua.full_name}</p>
              <p className="text-muted mt-0.5">
                {ua.submitted}/{ua.total} Submitted • {ua.pending} Pending
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Item Filter Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchItem}
              onChange={(e) => setSearchItem(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadDetail()}
              placeholder="Search identifier or form ref..."
              className="input-field pl-9"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input-field w-48"
          >
            <option value="">All Item Statuses</option>
            <option value="OUTSTANDING">All Outstanding (Pending + Draft)</option>
            <option value="PENDING">PENDING</option>
            <option value="IN_PROGRESS">IN PROGRESS</option>
            <option value="SUBMITTED">SUBMITTED</option>
          </select>

          {statusFilter && (
            <button
              onClick={() => {
                setStatusFilter('');
                setUserFilter('');
                setSearchParams({});
              }}
              className="text-xs font-semibold text-crimson underline"
            >
              Clear Filter
            </button>
          )}
        </div>

        {isAdmin && selectedIds.length > 0 && (
          <button
            onClick={() => {
              setBulkMode('selected');
              setBulkOpen(true);
            }}
            className="btn-primary py-1.5 text-xs"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Reassign {selectedIds.length} Selected Unit(s)
          </button>
        )}
      </div>

      {/* Individual Equipment Feedback Forms Table */}
      <div className="card-surface overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[880px]">
          <thead>
            <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
              {isAdmin && (
                <th className="py-3 px-3 w-10">
                  <input
                    type="checkbox"
                    onChange={selectAllUnsubmittedVisible}
                    checked={
                      selectedIds.length > 0 &&
                      selectedIds.length ===
                        detail.items.filter((i: any) => i.form_status !== 'SUBMITTED').length
                    }
                    className="accent-olive"
                  />
                </th>
              )}
              <th className="py-3 px-4">#</th>
              <th className="py-3 px-4">Equipment Identifier</th>
              <th className="py-3 px-4">Form ID</th>
              <th className="py-3 px-4">Assigned User</th>
              <th className="py-3 px-4">Form Status</th>
              <th className="py-3 px-4">Submitted Date</th>
              <th className="py-3 px-4 text-right">Response</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-khakiborder text-sm">
            {detail.items.map((item: any) => {
              const isSubmitted = item.form_status === 'SUBMITTED';
              return (
                <tr key={item.equipment_item_id} className="hover:bg-subtle/40">
                  {isAdmin && (
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        disabled={isSubmitted}
                        checked={selectedIds.includes(item.equipment_item_id)}
                        onChange={() => toggleItemSelection(item.equipment_item_id)}
                        className="accent-olive disabled:opacity-30"
                      />
                    </td>
                  )}
                  <td className="py-2.5 px-4 font-mono text-xs text-muted">
                    {item.item_sequence}
                  </td>
                  <td className="py-2.5 px-4 font-mono font-bold text-ink">
                    {item.equipment_identifier}
                    {item.serial_number && (
                      <span className="block text-[11px] font-normal text-muted">
                        S/N: {item.serial_number}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-muted">
                    {item.form_reference}
                  </td>
                  <td className="py-2.5 px-4">
                    {item.assigned_user_name ? (
                      <div>
                        <p className="font-semibold text-ink">{item.assigned_user_name}</p>
                        <p className="text-xs text-muted">@{item.assigned_username}</p>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-crimson">Unassigned</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusBadge
                      status={
                        isSubmitted
                          ? item.approval_status === 'APPROVED'
                            ? 'APPROVED'
                            : 'PENDING_APPROVAL'
                          : item.form_status
                      }
                    />
                  </td>
                  <td className="py-2.5 px-4 text-xs text-muted">
                    {formatDateTime(item.submitted_at)}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {isSubmitted ? (
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {item.approval_status !== 'APPROVED' && (
                          <>
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleInlineReview(item.feedback_form_id, 'APPROVE')}
                              className="btn-primary py-1 px-2.5 text-xs"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleInlineReview(item.feedback_form_id, 'REJECT')}
                              className="btn-danger py-1 px-2.5 text-xs"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => inspectSubmission(item.feedback_form_id)}
                          className="btn-secondary py-1 px-2.5 text-xs"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Feedback
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Awaiting User</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Bulk / Range Assignment Modal */}
      <ConfirmActionModal
        open={Boolean(inlineReviewModal)}
        title={
          inlineReviewModal?.decision === 'REJECT'
            ? 'Reject & Return for Revision'
            : 'Approve Submission'
        }
        description={
          inlineReviewModal?.decision === 'REJECT'
            ? 'This submission will be returned to the evaluator as an editable draft so they can revise and resubmit.'
            : 'Approve and permanently lock this submission? The user will no longer be able to pull it back.'
        }
        confirmLabel={
          inlineReviewModal?.decision === 'REJECT' ? 'Reject & Return' : 'Approve Submission'
        }
        confirmVariant={inlineReviewModal?.decision === 'REJECT' ? 'danger' : 'primary'}
        inputLabel={
          inlineReviewModal?.decision === 'REJECT'
            ? 'Reason for Revision'
            : 'Approval Note (Optional)'
        }
        inputPlaceholder={
          inlineReviewModal?.decision === 'REJECT'
            ? 'Explain what needs to be updated...'
            : 'Optional note for the evaluator...'
        }
        inputRequired={inlineReviewModal?.decision === 'REJECT'}
        loading={reviewing}
        onClose={() => setInlineReviewModal(null)}
        onConfirm={confirmInlineReview}
      />

      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Assign / Reassign Equipment Units to User"
        subtitle="Only unsubmitted equipment forms will be reassigned; locked submissions are untouched."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleBulkAssign} className="space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setBulkMode('range')}
              className={`flex-1 py-2 rounded text-xs font-bold border ${
                bulkMode === 'range'
                  ? 'bg-olive text-white border-olive'
                  : 'bg-subtle text-ink border-khakiborder'
              }`}
            >
              By Sequence Range (1..{detail.total_quantity})
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => setBulkMode('selected')}
              className={`flex-1 py-2 rounded text-xs font-bold border disabled:opacity-40 ${
                bulkMode === 'selected'
                  ? 'bg-olive text-white border-olive'
                  : 'bg-subtle text-ink border-khakiborder'
              }`}
            >
              Selected Checkboxes ({selectedIds.length})
            </button>
          </div>

          {bulkMode === 'range' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label-text">Start Sequence #</label>
                <input
                  type="number"
                  min={1}
                  max={detail.total_quantity}
                  value={rangeStart}
                  onChange={(e) => setRangeStart(Number(e.target.value))}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">End Sequence #</label>
                <input
                  type="number"
                  min={1}
                  max={detail.total_quantity}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(Number(e.target.value))}
                  className="input-field"
                />
              </div>
            </div>
          )}

          <div>
            <label className="label-text">Assign To Formation User *</label>
            <select
              required
              value={targetUserId}
              onChange={(e) => setTargetUserId(e.target.value)}
              className="input-field"
            >
              <option value="">Select active user...</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name} (@{u.username})
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBulkOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Apply Assignment
            </button>
          </div>
        </form>
      </Modal>

      {/* Submission Detail Viewer Modal */}
      <Modal
        open={Boolean(submissionView)}
        onClose={() => setSubmissionView(null)}
        title={`Submitted Assessment — ${submissionView?.equipment?.equipment_identifier || ''}`}
        subtitle={`Submission Ref: ${
          submissionView?.submission?.submission_reference || ''
        } • Submitted ${formatDateTime(submissionView?.submission?.submitted_at)}`}
        maxWidth="max-w-4xl"
      >
        {submissionView && submissionView.submission && (
          <div className="space-y-4">
            <div className="p-3 rounded bg-subtle border border-khakiborder text-xs grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <span className="text-muted font-semibold">Equipment:</span>{' '}
                <span className="font-bold text-ink">
                  {submissionView.equipment.equipment_name}
                </span>
              </div>
              <div>
                <span className="text-muted font-semibold">Submitted By:</span>{' '}
                <span className="font-bold text-ink">
                  {submissionView.assigned_user?.full_name}
                </span>
              </div>
              <div className="truncate">
                <span className="text-muted font-semibold">SHA-256 Seal:</span>{' '}
                <code className="text-ink">
                  {submissionView.submission.integrity_checksum.slice(0, 18)}...
                </code>
              </div>
            </div>

            {submissionView.can_review ? (
              <div className="p-4 rounded-xl bg-subtle border border-khakiborder space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-ink">
                    Admin Review Action
                  </p>
                  <StatusBadge status="PENDING_APPROVAL" />
                </div>
                <input
                  type="text"
                  value={reviewRemarks}
                  onChange={(e) => setReviewRemarks(e.target.value)}
                  placeholder="Optional approval note, or required reason if rejecting for revision..."
                  className="input-field text-xs"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => handleReviewSubmission('REJECT')}
                    className="btn-danger py-1.5 px-3 text-xs"
                  >
                    {reviewing ? 'Processing...' : 'Reject & Return for Edit'}
                  </button>
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => handleReviewSubmission('APPROVE')}
                    className="btn-primary py-1.5 px-3 text-xs"
                  >
                    {reviewing ? 'Processing...' : 'Approve Submission'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-sage-bg border border-olive/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-sage-text">
                  {submissionView.submission.approval_status === 'APPROVED'
                    ? `Approved${submissionView.submission.reviewed_by_name ? ` by ${submissionView.submission.reviewed_by_name}` : ''}`
                    : 'Pending Admin Approval'}
                </span>
                <StatusBadge
                  status={
                    submissionView.submission.approval_status === 'APPROVED'
                      ? 'APPROVED'
                      : 'PENDING_APPROVAL'
                  }
                />
              </div>
            )}

            <DynamicFormRenderer
              schema={submissionView.template_version.schema_json}
              value={submissionView.submission.response_json.sections}
              readOnly
            />
          </div>
        )}
      </Modal>

      {remindBanner && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl bg-olive text-white text-xs font-semibold shadow-elevated flex items-center gap-3">
          <span>{remindBanner}</span>
          <button onClick={() => setRemindBanner(null)} className="underline text-gold">
            Close
          </button>
        </div>
      )}

      <Modal
        open={remindOpen}
        onClose={() => setRemindOpen(false)}
        title={`Remind Pending Evaluators — ${detail.reference_code}`}
        subtitle="Sends an in-app notification to every User / Sub-User who still has pending forms in this distribution."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSendPendingReminder} className="space-y-4">
          <div>
            <label className="label-text">Reminder Message</label>
            <textarea
              required
              rows={3}
              value={remindMsg}
              onChange={(e) => setRemindMsg(e.target.value)}
              className="input-field text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRemindOpen(false)} className="btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={reminding} className="btn-primary text-xs">
              <Bell className="w-3.5 h-3.5" />
              {reminding ? 'Sending...' : 'Send Reminder'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
