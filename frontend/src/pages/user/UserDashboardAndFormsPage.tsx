import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpDown, CheckCircle2, ClipboardEdit, Clock, Eye, FileText, RotateCcw, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiRequest, ApiError } from '../../lib/api';
import {
  ConfirmActionModal,
  EmptyState,
  KpiCard,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDate,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const UserDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const isSubUser = Boolean(user?.parent_user_id);
  const navigate = useNavigate();
  const [data, setData] = useState<any | null>(null);
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(false);
  const [pullingBackId, setPullingBackId] = useState<string | null>(null);
  const [pullBackModalId, setPullBackModalId] = useState<string | null>(null);

  const loadDashboard = () => {
    apiRequest('/dashboard/user').then(setData);
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleDashboardPullBack = (formId: string) => {
    setPullBackModalId(formId);
  };

  const confirmDashboardPullBack = async () => {
    if (!pullBackModalId) return;
    setPullingBackId(pullBackModalId);
    try {
      await apiRequest(`/feedback-forms/${pullBackModalId}/pull-back`, { method: 'POST' });
      setPullBackModalId(null);
      loadDashboard();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : 'Unable to pull back this form.');
    } finally {
      setPullingBackId(null);
    }
  };

  if (!data) {
    return <div className="card-surface p-8 text-center text-sm text-muted">Loading your dashboard...</div>;
  }

  const filterAndSort = (list: any[]) => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? list.filter(
          (f) =>
            f.equipment_name.toLowerCase().includes(q) ||
            f.equipment_identifier.toLowerCase().includes(q) ||
            f.distribution_reference.toLowerCase().includes(q)
        )
      : list;

    return [...filtered].sort((a, b) => {
      const da = new Date(a.assigned_date).getTime();
      const db = new Date(b.assigned_date).getTime();
      return sortAsc ? da - db : db - da;
    });
  };

  const pendingForms = filterAndSort(data.pending_forms || []);
  const completedForms = filterAndSort(data.completed_forms || []);

  return (
    <div>
      <PageHeader
        title={isSubUser ? 'Sub-User Equipment Feedback Dashboard' : 'My Equipment Feedback Dashboard'}
        description="Complete assigned unit-level equipment evaluations, review your entries, and submit locked feedback."
      />

      {/* 3 User KPI Cards + Overall Progress Indicator (PRD §4.3) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
        <KpiCard
          label="Total Assigned Forms"
          value={data.kpis.total_assigned_forms}
          icon={<FileText className="w-5 h-5" />}
          onClick={() => navigate('/user/forms')}
        />
        <KpiCard
          label="Pending Forms"
          value={data.kpis.pending_forms}
          subtext="Requires assessment submission"
          accent="crimson"
          icon={<Clock className="w-5 h-5" />}
          onClick={() => navigate('/user/pending')}
        />
        <KpiCard
          label="Completed Forms"
          value={data.kpis.completed_forms}
          subtext="Submitted & permanently locked"
          icon={<CheckCircle2 className="w-5 h-5" />}
          onClick={() => navigate('/user/completed')}
        />
      </div>

      {/* Search & Sort Controls */}
      <div className="mb-6 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by equipment name, unit identifier, or distribution ref..."
            className="input-field pl-9"
          />
        </div>
        <button onClick={() => setSortAsc(!sortAsc)} className="btn-secondary">
          <ArrowUpDown className="w-4 h-4" />
          Sort Date: {sortAsc ? 'Oldest First' : 'Newest First'}
        </button>
      </div>

      {/* Section 1: Pending Feedback Forms */}
      <div className="mb-8">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-crimson" />
            Pending Feedback Forms ({pendingForms.length})
          </h2>
        </div>

        {pendingForms.length === 0 ? (
          <EmptyState
            title="All Caught Up"
            description="You have no pending equipment feedback forms matching this filter."
          />
        ) : (
          <div className="card-surface overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                  <th className="py-3 px-4">Equipment Name</th>
                  <th className="py-3 px-4">Equipment Identifier</th>
                  <th className="py-3 px-4">Distribution Reference</th>
                  <th className="py-3 px-4">Assigned Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {pendingForms.map((f) => (
                  <tr key={f.feedback_form_id} className="hover:bg-subtle/50">
                    <td className="py-3 px-4">
                      <p className="font-bold text-ink">{f.equipment_name}</p>
                      <p className="text-xs text-muted">{f.category_name}</p>
                    </td>
                    <td className="py-3 px-4 tabular-nums font-semibold text-ink">
                      {f.equipment_identifier}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-xs text-muted">
                      {f.distribution_reference}
                    </td>
                    <td className="py-3 px-4 text-xs text-muted">
                      {formatDate(f.assigned_date)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status={f.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => navigate(`/user/forms/${f.feedback_form_id}`)}
                        className="btn-primary py-1.5 px-3 text-xs"
                      >
                        <ClipboardEdit className="w-3.5 h-3.5" />
                        {f.status === 'IN_PROGRESS' ? 'Resume Form' : 'Fill Form'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 2: Completed Feedback Forms */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-bold text-ink flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-olive" />
            Completed Feedback Forms ({completedForms.length})
          </h2>
        </div>

        {completedForms.length === 0 ? (
          <EmptyState
            title="No Completed Submissions Yet"
            description="Submitted feedback forms will appear here as locked records."
          />
        ) : (
          <div className="card-surface overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                  <th className="py-3 px-4">Equipment Name</th>
                  <th className="py-3 px-4">Equipment Identifier</th>
                  <th className="py-3 px-4">Submission Reference</th>
                  <th className="py-3 px-4">Submission Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {completedForms.map((f) => (
                  <tr key={f.feedback_form_id} className="hover:bg-subtle/50">
                    <td className="py-3 px-4 font-bold text-ink">{f.equipment_name}</td>
                    <td className="py-3 px-4 tabular-nums text-sm font-medium text-ink">
                      {f.equipment_identifier}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-sm text-olive font-semibold">
                      {f.submission_reference || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-muted">
                      {formatDateTime(f.submitted_at)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge status="SUBMITTED" />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {f.can_pull_back && (
                          <button
                            type="button"
                            disabled={pullingBackId === f.feedback_form_id}
                            onClick={() => handleDashboardPullBack(f.feedback_form_id)}
                            className="btn-secondary py-1.5 px-3 text-xs border-crimson/40 text-crimson hover:bg-crimson hover:text-white"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            {pullingBackId === f.feedback_form_id ? 'Pulling Back...' : 'Pull Back'}
                          </button>
                        )}
                        <button
                          onClick={() => navigate(`/user/forms/${f.feedback_form_id}`)}
                          className="btn-secondary py-1.5 px-3 text-xs"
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
      </div>

      {/* Sub-Users Progress Section (visible when this User has assigned Sub-Users) */}
      {(data.sub_users || []).length > 0 && (
        <div className="card-surface p-5 mt-6">
          <div className="mb-4">
            <h3 className="text-base font-bold text-ink">
              Sub-Users Under Your Supervision ({data.sub_users.length})
            </h3>
            <p className="text-xs text-muted">
              Track completion status of forms assigned to Sub-Users reporting to you.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase text-ink">
                  <th className="py-2.5 px-4">Sub-User / Unit</th>
                  <th className="py-2.5 px-4">Forms (Completed / Total)</th>
                  <th className="py-2.5 px-4">Pending</th>
                  <th className="py-2.5 px-4 w-48">Completion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {data.sub_users.map((su: any) => (
                  <tr key={su.id} className="hover:bg-subtle/40">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-ink">{su.full_name}</p>
                      <p className="text-xs text-muted">
                        @{su.username} • {su.unit_designation || 'Sub-User'}
                      </p>
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <span className="font-bold text-ink">{su.submitted_forms}</span>
                      <span className="text-muted"> / {su.assigned_forms}</span>
                    </td>
                    <td className="py-3 px-4 tabular-nums font-semibold text-crimson">
                      {su.pending_forms}
                    </td>
                    <td className="py-3 px-4">
                      <ProgressBar percentage={su.completion_percentage} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ConfirmActionModal
        open={Boolean(pullBackModalId)}
        title="Pull Back Submitted Form"
        description="Pull back this submitted form to an editable draft so you can revise and resubmit?"
        confirmLabel="Pull Back"
        confirmVariant="danger"
        loading={Boolean(pullingBackId)}
        onClose={() => setPullBackModalId(null)}
        onConfirm={confirmDashboardPullBack}
      />
    </div>
  );
};

export const UserFormsListPage: React.FC<{
  presetFilter?: 'ALL' | 'PENDING_ALL' | 'SUBMITTED';
}> = ({ presetFilter = 'ALL' }) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const formBasePath = user?.role === 'ADMIN' ? '/admin/my-forms' : '/user/forms';
  const [forms, setForms] = useState<any[]>([]);
  const [status, setStatus] = useState<string>(
    presetFilter === 'ALL' ? '' : presetFilter
  );
  const [search, setSearch] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [loading, setLoading] = useState(true);
  const [pullingBackId, setPullingBackId] = useState<string | null>(null);
  const [pullBackModalId, setPullBackModalId] = useState<string | null>(null);

  const handlePullBack = (formId: string) => {
    setPullBackModalId(formId);
  };

  const confirmPullBack = async () => {
    if (!pullBackModalId) return;
    setPullingBackId(pullBackModalId);
    try {
      await apiRequest(`/feedback-forms/${pullBackModalId}/pull-back`, { method: 'POST' });
      setPullBackModalId(null);
      await fetchForms();
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : 'Unable to pull back this form.');
    } finally {
      setPullingBackId(null);
    }
  };

  useEffect(() => {
    setStatus(presetFilter === 'ALL' ? '' : presetFilter);
  }, [presetFilter]);

  const fetchForms = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      if (search) qs.set('search', search);
      qs.set('sort_order', sortOrder);
      const res = await apiRequest<{ items: any[] }>(`/my-forms?${qs.toString()}`);
      const sorted = [...res.items].sort((a, b) => {
        const aSubmitted = a.status === 'SUBMITTED' ? 1 : 0;
        const bSubmitted = b.status === 'SUBMITTED' ? 1 : 0;
        return aSubmitted - bSubmitted;
      });
      setForms(sorted);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchForms();
  }, [status, sortOrder]);

  const pageTitle =
    presetFilter === 'PENDING_ALL'
      ? 'Pending Equipment Feedback Forms'
      : presetFilter === 'SUBMITTED'
      ? 'Completed & Locked Feedback Forms'
      : 'My Assigned Feedback Forms';

  return (
    <div>
      <PageHeader
        title={pageTitle}
        description="Select any assigned equipment unit to complete or inspect its 7-section evaluation."
      />

      <div className="mb-5 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && fetchForms()}
            placeholder="Search equipment name or identifier..."
            className="input-field pl-9"
          />
        </div>

        {presetFilter === 'ALL' && (
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="input-field"
          >
            <option value="">All Statuses</option>
            <option value="PENDING_ALL">Pending</option>
            <option value="SUBMITTED">Submitted</option>
          </select>
        )}

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value as 'desc' | 'asc')}
          className="input-field"
        >
          <option value="desc">Newest Assignment First</option>
          <option value="asc">Oldest Assignment First</option>
        </select>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading forms...</div>
      ) : forms.length === 0 ? (
        <EmptyState
          title="No Matching Assigned Forms"
          description="No equipment forms match the current filter criteria."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {forms.map((f) => {
            const isLocked = f.status === 'SUBMITTED';
            return (
              <div
                key={f.feedback_form_id}
                className="card-surface p-4 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="tabular-nums text-xs font-bold text-olive">
                        {f.equipment_identifier}
                      </p>
                      <h3 className="text-base font-bold text-ink mt-0.5">{f.equipment_name}</h3>
                    </div>
                    <StatusBadge status={f.status} />
                  </div>
                  <div className="mt-3 text-xs text-muted space-y-1">
                    <p>
                      <span className="font-semibold text-ink">Class:</span>{' '}
                      {f.category_name}
                    </p>
                    <p>
                      <span className="font-semibold text-ink">Distribution:</span>{' '}
                      {f.distribution_reference} — {f.distribution_name}
                    </p>
                    <p>
                      <span className="font-semibold text-ink">Assigned Date:</span>{' '}
                      {formatDate(f.assigned_date)} • Template v{f.template_version_number}
                    </p>
                    {f.submitted_at && (
                      <p>
                        <span className="font-semibold text-ink">Submitted:</span>{' '}
                        {formatDateTime(f.submitted_at)} ({f.submission_reference})
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-khakiborder flex flex-wrap items-center justify-end gap-2">
                  {isLocked && f.can_pull_back && (
                    <button
                      type="button"
                      disabled={pullingBackId === f.feedback_form_id}
                      onClick={() => handlePullBack(f.feedback_form_id)}
                      className="btn-secondary w-full sm:w-auto border-crimson/40 text-crimson hover:bg-crimson hover:text-white"
                    >
                      <RotateCcw className="w-4 h-4" />
                      {pullingBackId === f.feedback_form_id ? 'Pulling Back...' : 'Pull Back'}
                    </button>
                  )}
                  <button
                    onClick={() => navigate(`${formBasePath}/${f.feedback_form_id}`)}
                    className={isLocked ? 'btn-secondary w-full sm:w-auto' : 'btn-primary w-full sm:w-auto'}
                  >
                    {isLocked ? (
                      <>
                        <Eye className="w-4 h-4" /> View Submission
                      </>
                    ) : (
                      <>
                        <ClipboardEdit className="w-4 h-4" />{' '}
                        {f.status === 'IN_PROGRESS' ? 'Continue Assessment' : 'Fill Feedback Form'}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <ConfirmActionModal
        open={Boolean(pullBackModalId)}
        title="Pull Back Submitted Form"
        description="Pull back this submitted form to an editable draft so you can revise and resubmit?"
        confirmLabel="Pull Back"
        confirmVariant="danger"
        loading={Boolean(pullingBackId)}
        onClose={() => setPullBackModalId(null)}
        onConfirm={confirmPullBack}
      />
    </div>
  );
};

export const UserSubUsersPage: React.FC = () => {
  const [data, setData] = useState<any | null>(null);
  const [detailModal, setDetailModal] = useState<any | null>(null);

  useEffect(() => {
    apiRequest('/dashboard/user').then(setData).catch(() => setData({ sub_users: [] }));
  }, []);

  const openSubUserDetail = async (subUserId: string) => {
    const res = await apiRequest(`/users/${subUserId}`);
    setDetailModal(res);
  };

  if (!data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-muted">
        Loading your Sub-Users...
      </div>
    );
  }

  const subUsers: any[] = data.sub_users || [];
  const totalAssigned = subUsers.reduce((acc, s) => acc + (s.assigned_forms || 0), 0);
  const totalSubmitted = subUsers.reduce((acc, s) => acc + (s.submitted_forms || 0), 0);
  const totalPending = subUsers.reduce((acc, s) => acc + (s.pending_forms || 0), 0);

  return (
    <div>
      <PageHeader
        breadcrumb="Field Evaluator • Sub-Users"
        title="Sub-Users Under Your Supervision"
        description="View Sub-Users reporting to you, their unit details, and assigned equipment feedback progress."
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <KpiCard label="Total Sub-Users" value={subUsers.length} />
        <KpiCard label="Assigned Forms" value={totalAssigned} />
        <KpiCard label="Completed Forms" value={totalSubmitted} accent="olive" />
        <KpiCard label="Pending Forms" value={totalPending} accent="crimson" />
      </div>

      {subUsers.length === 0 ? (
        <EmptyState
          title="No Sub-Users Assigned Under You"
          description="Sub-Users created by Super Admin under your account will appear here."
        />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase text-ink">
                <th className="py-3 px-4">Sub-User / Unit</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Forms (Completed / Total)</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4 w-48">Completion</th>
                <th className="py-3 px-4 text-right">Assigned Units</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {subUsers.map((su) => (
                <tr key={su.id} className="hover:bg-subtle/40">
                  <td className="py-3 px-4">
                    <p className="font-bold text-ink">{su.full_name}</p>
                    <p className="text-xs text-muted">
                      @{su.username} • {su.unit_designation || 'Sub-User'}
                      {su.contact_info ? ` • ${su.contact_info}` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={su.is_active ? 'ACTIVE' : 'INACTIVE'} />
                  </td>
                  <td className="py-3 px-4 tabular-nums">
                    <span className="font-bold text-ink">{su.submitted_forms}</span>
                    <span className="text-muted"> / {su.assigned_forms}</span>
                  </td>
                  <td className="py-3 px-4 tabular-nums font-semibold text-crimson">
                    {su.pending_forms}
                  </td>
                  <td className="py-3 px-4">
                    <ProgressBar percentage={su.completion_percentage} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openSubUserDetail(su.id)}
                      className="btn-secondary py-1.5 px-3 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Units
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(detailModal)}
        onClose={() => setDetailModal(null)}
        title={`Assigned Equipment — ${detailModal?.user?.full_name || ''}`}
        subtitle={detailModal?.user?.unit_designation || 'Sub-User Assignments'}
        maxWidth="max-w-3xl"
      >
        {detailModal && (
          <div className="space-y-3">
            {(detailModal.assignments || []).length === 0 ? (
              <p className="text-sm text-muted">No equipment units assigned to this Sub-User yet.</p>
            ) : (
              <div className="overflow-x-auto border border-khakiborder rounded">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-chrome border-b border-khakiborder uppercase text-ink">
                      <th className="py-2 px-3">Equipment Unit</th>
                      <th className="py-2 px-3">Distribution</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Submitted At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khakiborder">
                    {detailModal.assignments.map((a: any) => (
                      <tr key={a.feedback_form_id}>
                        <td className="py-2 px-3">
                          <p className="font-semibold text-ink">{a.equipment_name}</p>
                          <p className="font-mono text-muted">{a.equipment_identifier}</p>
                        </td>
                        <td className="py-2 px-3 font-mono text-muted">
                          {a.distribution_reference}
                        </td>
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
