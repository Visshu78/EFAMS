import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Eye, Search } from 'lucide-react';
import { apiRequest, openAuthenticatedPdf } from '../../lib/api';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import {
  ConfirmActionModal,
  EmptyState,
  Modal,
  PageHeader,
  StatusBadge,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const PendingApprovalsPage: React.FC = () => {
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [detailModal, setDetailModal] = useState<any | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [inlineReviewModal, setInlineReviewModal] = useState<{
    formId: string;
    decision: 'APPROVE' | 'REJECT';
  } | null>(null);

  const loadPendingApprovals = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: any[] }>('/submissions?status=SUBMITTED');
      const pending = (res.items || []).filter((r) => r.approval_status !== 'APPROVED');
      setRecords(pending);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPendingApprovals();
    const onRefresh = () => loadPendingApprovals();
    window.addEventListener('parakh:notifications-updated', onRefresh);
    return () => window.removeEventListener('parakh:notifications-updated', onRefresh);
  }, []);

  const openDetail = async (formId: string) => {
    setReviewRemarks('');
    const rec = await apiRequest(`/submissions/${formId}`);
    setDetailModal(rec);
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
      await loadPendingApprovals();
      window.dispatchEvent(new Event('parakh:approvals-updated'));
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err: any) {
      alert(err?.message || 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const handleModalReview = async (decision: 'APPROVE' | 'REJECT') => {
    if (!detailModal?.feedback_form_id) return;
    if (decision === 'REJECT' && !reviewRemarks.trim()) {
      alert('Please enter a short reason before rejecting so the evaluator knows what to revise.');
      return;
    }
    setReviewing(true);
    try {
      await apiRequest(`/submissions/${detailModal.feedback_form_id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, remarks: reviewRemarks.trim() || null }),
      });
      setDetailModal(null);
      setReviewRemarks('');
      await loadPendingApprovals();
      window.dispatchEvent(new Event('parakh:approvals-updated'));
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err: any) {
      alert(err?.message || 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const filtered = records.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (r.equipment_name || '').toLowerCase().includes(q) ||
      (r.equipment_identifier || '').toLowerCase().includes(q) ||
      (r.assigned_user_name || '').toLowerCase().includes(q) ||
      (r.distribution_reference || '').toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Pending Approvals"
        description="Review incoming feedback submissions from your evaluators. Approve to permanently lock, or reject to return for revision."
        actions={
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gold/15 border border-gold/40 text-xs font-bold text-ink tabular-nums">
            <CheckCircle2 className="w-3.5 h-3.5 text-olive" />
            {records.length} Awaiting Review
          </span>
        }
      />

      <div className="mb-5 max-w-md relative">
        <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search equipment, identifier, distribution, or evaluator..."
          className="input-field pl-9"
        />
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading pending approvals...
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No Pending Approvals"
          description="All submitted feedback forms for your distributions have been reviewed."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Equipment</th>
                <th className="py-3 px-4">Distribution</th>
                <th className="py-3 px-4">Submitted By</th>
                <th className="py-3 px-4">Submitted On</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {filtered.map((r) => (
                <tr key={r.feedback_form_id} className="hover:bg-subtle/40">
                  <td className="py-3 px-4">
                    <p className="font-bold text-ink">{r.equipment_name}</p>
                    <p className="text-xs text-muted tabular-nums">{r.equipment_identifier}</p>
                  </td>
                  <td className="py-3 px-4 text-xs text-muted tabular-nums font-medium">
                    {r.distribution_reference || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs font-semibold text-ink">
                    {r.assigned_user_name || '—'}
                  </td>
                  <td className="py-3 px-4 text-xs text-muted whitespace-nowrap">
                    {formatDateTime(r.submitted_at)}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status="PENDING_APPROVAL" />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() =>
                          setInlineReviewModal({
                            formId: r.feedback_form_id,
                            decision: 'APPROVE',
                          })
                        }
                        className="btn-primary py-1 px-2.5 text-xs"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={reviewing}
                        onClick={() =>
                          setInlineReviewModal({
                            formId: r.feedback_form_id,
                            decision: 'REJECT',
                          })
                        }
                        className="btn-danger py-1 px-2.5 text-xs"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => openDetail(r.feedback_form_id)}
                        className="btn-secondary py-1 px-2.5 text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View Submission
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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
            : 'Approve and permanently lock this submission? The evaluator will no longer be able to pull it back.'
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
        open={Boolean(detailModal)}
        onClose={() => setDetailModal(null)}
        title={`${detailModal?.equipment?.equipment_name || ''} (${
          detailModal?.equipment?.equipment_identifier || ''
        })`}
        subtitle={`Submitted by ${
          detailModal?.assigned_user?.full_name || ''
        } on ${formatDateTime(detailModal?.submission?.submitted_at)}`}
        maxWidth="max-w-4xl"
      >
        {detailModal && detailModal.submission && (
          <div className="space-y-4">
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
              <div className="flex flex-wrap justify-between items-center gap-2">
                <button
                  type="button"
                  onClick={() => openAuthenticatedPdf(`/submissions/${detailModal.feedback_form_id}/pdf`)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  View as PDF
                </button>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => handleModalReview('REJECT')}
                    className="btn-danger py-1.5 px-3 text-xs"
                  >
                    {reviewing ? 'Processing...' : 'Reject & Return for Edit'}
                  </button>
                  <button
                    type="button"
                    disabled={reviewing}
                    onClick={() => handleModalReview('APPROVE')}
                    className="btn-primary py-1.5 px-3 text-xs"
                  >
                    {reviewing ? 'Processing...' : 'Approve Submission'}
                  </button>
                </div>
              </div>
            </div>

            <DynamicFormRenderer
              schema={detailModal.template_version.schema_json}
              value={detailModal.submission.response_json.sections}
              readOnly
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
