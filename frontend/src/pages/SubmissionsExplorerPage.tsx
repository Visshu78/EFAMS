import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  FolderKanban,
  Search,
  Users,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedReport, openAuthenticatedPdf } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { DynamicFormRenderer } from '../components/forms/DynamicFormRenderer';
import {
  ConfirmActionModal,
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../components/ui/SharedComponents';

export const SubmissionsExplorerPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [searchParams] = useSearchParams();

  const [records, setRecords] = useState<any[]>([]);
  const [admins, setAdmins] = useState<any[]>([]);
  const [distributions, setDistributions] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);

  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || '');
  const [search, setSearch] = useState('');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [adminFilter, setAdminFilter] = useState('');
  const [distFilter, setDistFilter] = useState(searchParams.get('distribution_id') || '');
  const [catFilter, setCatFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [tmplFilter, setTmplFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedEquipment, setSelectedEquipment] = useState<string | null>(
    searchParams.get('equipment')
  );
  const [viewMode, setViewMode] = useState<'hierarchy' | 'flat'>('hierarchy');

  const [detailModal, setDetailModal] = useState<any | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [inlineReviewModal, setInlineReviewModal] = useState<{
    formId: string;
    decision: 'APPROVE' | 'REJECT';
  } | null>(null);

  const buildQueryString = () => {
    const qs = new URLSearchParams();
    if (isSuperAdmin && adminFilter) qs.set('admin_id', adminFilter);
    if (distFilter) qs.set('distribution_id', distFilter);
    if (catFilter) qs.set('category_id', catFilter);
    if (userFilter) qs.set('user_id', userFilter);
    if (tmplFilter) qs.set('template_id', tmplFilter);
    if (statusFilter) qs.set('status', statusFilter);
    if (dateFrom) qs.set('date_from', dateFrom);
    if (dateTo) qs.set('date_to', dateTo);
    if (search) qs.set('search', search);
    return qs.toString();
  };

  const fetchRecords = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ items: any[] }>(`/submissions?${buildQueryString()}`);
      setRecords(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecords();
  }, [adminFilter, distFilter, catFilter, userFilter, tmplFilter, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/distributions')
      .then((r) => setDistributions(r.items))
      .catch(() => null);
    apiRequest<{ items: any[] }>('/categories')
      .then((r) => setCategories(r.items))
      .catch(() => null);
    apiRequest<{ items: any[] }>('/users')
      .then((r) => setUsers(r.items))
      .catch(() => null);
    apiRequest<{ items: any[] }>('/form-templates')
      .then((r) => setTemplates(r.items))
      .catch(() => null);
    if (isSuperAdmin) {
      apiRequest<{ items: any[] }>('/admins')
        .then((r) => setAdmins(r.items))
        .catch(() => null);
    }
  }, [isSuperAdmin]);

  const handleExport = async (fmt: 'csv' | 'xlsx') => {
    const q = buildQueryString();
    const path = `/submissions/export?format=${fmt}${q ? `&${q}` : ''}`;
    await downloadAuthenticatedReport(path, `efams_feedback_report.${fmt}`);
  };

  const openDetail = async (formId: string) => {
    setReviewRemarks('');
    const rec = await apiRequest(`/submissions/${formId}`);
    setDetailModal(rec);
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
      fetchRecords();
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err: any) {
      alert(err?.message || 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const handleReviewDecision = async (decision: 'APPROVE' | 'REJECT') => {
    if (!detailModal?.feedback_form_id) return;
    if (decision === 'REJECT' && !reviewRemarks.trim()) {
      alert('Please enter a short reason/remark before rejecting so the user knows what to revise.');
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
      fetchRecords();
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err: any) {
      alert(err?.message || 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const activeExtraFilterCount = [
    adminFilter,
    distFilter,
    catFilter,
    userFilter,
    tmplFilter,
    dateFrom,
    dateTo,
  ].filter(Boolean).length;

  // Group records hierarchically: Equipment Name -> Distributions -> People Giving Feedback
  const equipmentGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        equipment_name: string;
        classes: Set<string>;
        distributions: Map<
          string,
          {
            distribution_id: string;
            distribution_reference: string;
            distribution_name: string;
            admin_name: string;
            category_name: string;
            items: any[];
            submitted: number;
          }
        >;
        people: Set<string>;
        total: number;
        submitted: number;
      }
    >();

    for (const r of records) {
      const eqName = r.equipment_name || 'Unnamed Equipment';
      if (!map.has(eqName)) {
        map.set(eqName, {
          equipment_name: eqName,
          classes: new Set<string>(),
          distributions: new Map(),
          people: new Set<string>(),
          total: 0,
          submitted: 0,
        });
      }
      const grp = map.get(eqName)!;
      if (r.category_name) grp.classes.add(r.category_name);
      if (r.assigned_user_name) grp.people.add(r.assigned_user_name);
      grp.total += 1;
      if (r.status === 'SUBMITTED') grp.submitted += 1;

      const dKey = r.distribution_id || 'unknown';
      if (!grp.distributions.has(dKey)) {
        grp.distributions.set(dKey, {
          distribution_id: dKey,
          distribution_reference: r.distribution_reference || '',
          distribution_name: r.distribution_name || 'Distribution',
          admin_name: r.admin_name || '',
          category_name: r.category_name || '',
          items: [],
          submitted: 0,
        });
      }
      const dGrp = grp.distributions.get(dKey)!;
      dGrp.items.push(r);
      if (r.status === 'SUBMITTED') dGrp.submitted += 1;
    }

    return Array.from(map.values())
      .map((g) => ({
        equipment_name: g.equipment_name,
        class_label: Array.from(g.classes).join(', ') || '—',
        distributions: Array.from(g.distributions.values()),
        people_count: g.people.size,
        total: g.total,
        submitted: g.submitted,
        completion_percentage: g.total > 0 ? Math.round((g.submitted / g.total) * 1000) / 10 : 0,
      }))
      .sort((a, b) => a.equipment_name.localeCompare(b.equipment_name));
  }, [records]);

  const activeEquipmentGroup = useMemo(
    () =>
      selectedEquipment
        ? equipmentGroups.find((g) => g.equipment_name === selectedEquipment) || null
        : null,
    [equipmentGroups, selectedEquipment]
  );

  return (
    <div>
      <PageHeader
        title="Feedback Submissions"
        description="Search submitted and pending equipment evaluations, view full responses, or export reports."
        actions={
          <>
            <button onClick={() => handleExport('csv')} className="btn-secondary">
              <Download className="w-4 h-4" />
              CSV
            </button>
            <button onClick={() => handleExport('xlsx')} className="btn-primary">
              <FileSpreadsheet className="w-4 h-4" />
              Export Excel
            </button>
          </>
        }
      />

      {/* Simple Top Bar: Search + Quick Status Tabs + Collapsible "More Filters" */}
      <div className="mb-5 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchRecords()}
              placeholder="Search equipment name or unit identifier..."
              className="input-field pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-khakiborder bg-subtle p-0.5">
              {[
                { label: 'All', value: '' },
                { label: 'Submitted', value: 'SUBMITTED' },
                { label: 'Pending', value: 'OUTSTANDING' },
              ].map((tab) => (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => setStatusFilter(tab.value)}
                  className={`px-3 py-1.5 rounded text-xs font-bold transition-colors ${
                    statusFilter === tab.value
                      ? 'bg-olive text-white'
                      : 'text-ink hover:bg-chrome'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-md border border-khakiborder bg-subtle p-0.5">
              {[
                { label: 'By Equipment', value: 'hierarchy' as const },
                { label: 'Flat List', value: 'flat' as const },
              ].map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => {
                    setViewMode(m.value);
                    if (m.value === 'flat') setSelectedEquipment(null);
                  }}
                  className={`px-3 py-1.5 rounded text-xs font-bold transition-colors ${
                    viewMode === m.value
                      ? 'bg-olive text-white'
                      : 'text-ink hover:bg-chrome'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
              className="btn-secondary py-1.5 text-xs"
            >
              <Filter className="w-3.5 h-3.5" />
              Filters {activeExtraFilterCount > 0 ? `(${activeExtraFilterCount})` : ''}
            </button>
          </div>
        </div>

        {showAdvancedFilters && (
          <div className="pt-3 border-t border-khakiborder grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {isSuperAdmin && (
              <select
                value={adminFilter}
                onChange={(e) => setAdminFilter(e.target.value)}
                className="input-field text-xs"
              >
                <option value="">All Formation Admins</option>
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.full_name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={distFilter}
              onChange={(e) => setDistFilter(e.target.value)}
              className="input-field text-xs"
            >
              <option value="">All Distributions</option>
              {distributions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.reference_code} — {d.equipment_name}
                </option>
              ))}
            </select>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="input-field text-xs"
            >
              <option value="">All Classes</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="input-field text-xs"
            >
              <option value="">All Assigned Users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>

            {isSuperAdmin && (
              <select
                value={tmplFilter}
                onChange={(e) => setTmplFilter(e.target.value)}
                className="input-field text-xs"
              >
                <option value="">All Forms</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-2 sm:col-span-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="input-field text-xs"
              />
              <span className="text-xs text-muted">to</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="input-field text-xs"
              />
              {activeExtraFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminFilter('');
                    setDistFilter('');
                    setCatFilter('');
                    setUserFilter('');
                    setTmplFilter('');
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-xs font-semibold text-crimson underline shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">Loading records...</div>
      ) : records.length === 0 ? (
        <EmptyState
          title="No Feedback Records Found"
          description="Try clearing search or filter options."
        />
      ) : viewMode === 'hierarchy' ? (
        activeEquipmentGroup ? (
          /* Level 2: Selected Equipment -> Distributions & People Giving Feedback */
          <div className="space-y-5">
            <div className="card-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedEquipment(null)}
                  className="btn-secondary py-1.5 px-3 text-xs shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  All Equipment
                </button>
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {activeEquipmentGroup.equipment_name}
                  </h2>
                  <p className="text-xs text-muted mt-0.5">
                    Class: {activeEquipmentGroup.class_label} •{' '}
                    {activeEquipmentGroup.distributions.length} Distribution(s) •{' '}
                    {activeEquipmentGroup.people_count} Evaluator(s)
                  </p>
                </div>
              </div>
              <div className="w-full sm:w-56">
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-muted font-semibold">Forms Completed</span>
                  <span className="font-bold text-ink tabular-nums">
                    {activeEquipmentGroup.submitted} / {activeEquipmentGroup.total}
                  </span>
                </div>
                <ProgressBar percentage={activeEquipmentGroup.completion_percentage} />
              </div>
            </div>

            {activeEquipmentGroup.distributions.map((dist) => {
              const distPct =
                dist.items.length > 0
                  ? Math.round((dist.submitted / dist.items.length) * 1000) / 10
                  : 0;
              return (
                <div key={dist.distribution_id} className="card-surface overflow-hidden">
                  <div className="bg-chrome px-4 py-3 border-b border-khakiborder flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <FolderKanban className="w-4 h-4 text-olive shrink-0" />
                      <div>
                        <p className="text-sm font-bold text-ink">
                          {dist.distribution_name}{' '}
                          <span className="font-mono text-xs font-normal text-muted">
                            ({dist.distribution_reference})
                          </span>
                        </p>
                        {isSuperAdmin && dist.admin_name && (
                          <p className="text-xs text-muted">Admin: {dist.admin_name}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-semibold text-ink tabular-nums">
                        {dist.submitted} / {dist.items.length} Completed ({distPct}%)
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[700px]">
                      <thead>
                        <tr className="bg-subtle/60 border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-muted">
                          <th className="py-2.5 px-4">Person Giving Feedback</th>
                          <th className="py-2.5 px-4">Equipment Unit ID</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4">Submitted Date</th>
                          <th className="py-2.5 px-4 text-right">Response</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-khakiborder text-sm">
                        {dist.items.map((r) => (
                          <tr key={r.feedback_form_id} className="hover:bg-subtle/40">
                            <td className="py-2.5 px-4">
                              <p className="font-semibold text-ink">
                                {r.assigned_user_name || 'Unassigned'}
                              </p>
                              {r.assigned_username && (
                                <p className="text-xs text-muted">@{r.assigned_username}</p>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-xs text-ink">
                              {r.equipment_identifier}
                            </td>
                            <td className="py-2.5 px-4">
                              <StatusBadge
                                status={
                                  r.status === 'SUBMITTED'
                                    ? r.approval_status === 'APPROVED'
                                      ? 'APPROVED'
                                      : 'PENDING_APPROVAL'
                                    : r.status
                                }
                              />
                            </td>
                            <td className="py-2.5 px-4 text-xs text-muted whitespace-nowrap">
                              {formatDateTime(r.submitted_at)}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {r.status === 'SUBMITTED' ? (
                                <button
                                  onClick={() => openDetail(r.feedback_form_id)}
                                  className="btn-secondary py-1 px-2.5 text-xs"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  View
                                </button>
                              ) : (
                                <span className="text-xs text-muted">Pending</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Level 1: Equipment Name List */
          <div className="card-surface overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                  <th className="py-3 px-4">Equipment Name</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Distributions</th>
                  <th className="py-3 px-4">People Giving Feedback</th>
                  <th className="py-3 px-4">Forms (Completed / Total)</th>
                  <th className="py-3 px-4 w-44">Progress</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder text-sm">
                {equipmentGroups.map((grp) => (
                  <tr
                    key={grp.equipment_name}
                    onClick={() => setSelectedEquipment(grp.equipment_name)}
                    className="hover:bg-subtle/60 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-bold text-ink hover:text-olive">{grp.equipment_name}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-muted">{grp.class_label}</td>
                    <td className="py-3.5 px-4 font-semibold tabular-nums text-ink">
                      {grp.distributions.length}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <Users className="w-3.5 h-3.5 text-olive" />
                        {grp.people_count}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 tabular-nums">
                      <span className="font-bold text-ink">{grp.submitted}</span>
                      <span className="text-muted"> / {grp.total}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <ProgressBar percentage={grp.completion_percentage} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-olive">
                        Open
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Equipment Unit</th>
                <th className="py-3 px-4">Class</th>
                {isSuperAdmin && <th className="py-3 px-4">Admin</th>}
                <th className="py-3 px-4">Assigned User</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Submitted Date</th>
                <th className="py-3 px-4 text-right">Response</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder text-sm">
              {records.map((r) => (
                <tr key={r.feedback_form_id} className="hover:bg-subtle/40">
                  <td className="py-3 px-4">
                    <p className="font-bold text-ink">{r.equipment_name}</p>
                    <p className="font-mono text-xs text-muted">{r.equipment_identifier}</p>
                  </td>
                  <td className="py-3 px-4 text-xs text-muted">{r.category_name}</td>
                  {isSuperAdmin && (
                    <td className="py-3 px-4 text-xs font-semibold text-ink">{r.admin_name}</td>
                  )}
                  <td className="py-3 px-4 text-xs font-semibold text-ink">
                    {r.assigned_user_name || 'Unassigned'}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      status={
                        r.status === 'SUBMITTED'
                          ? r.approval_status === 'APPROVED'
                            ? 'APPROVED'
                            : 'PENDING_APPROVAL'
                          : r.status
                      }
                    />
                  </td>
                  <td className="py-3 px-4 text-xs text-muted whitespace-nowrap">
                    {formatDateTime(r.submitted_at)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {r.status === 'SUBMITTED' ? (
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {r.approval_status !== 'APPROVED' && (
                          <>
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleInlineReview(r.feedback_form_id, 'APPROVE')}
                              className="btn-primary py-1 px-2.5 text-xs"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={reviewing}
                              onClick={() => handleInlineReview(r.feedback_form_id, 'REJECT')}
                              className="btn-danger py-1 px-2.5 text-xs"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => openDetail(r.feedback_form_id)}
                          className="btn-secondary py-1 px-2.5 text-xs"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">Pending</span>
                    )}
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
            {detailModal.can_review ? (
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
                      onClick={() => handleReviewDecision('REJECT')}
                      className="btn-danger py-1.5 px-3 text-xs"
                    >
                      {reviewing ? 'Processing...' : 'Reject & Return for Edit'}
                    </button>
                    <button
                      type="button"
                      disabled={reviewing}
                      onClick={() => handleReviewDecision('APPROVE')}
                      className="btn-primary py-1.5 px-3 text-xs"
                    >
                      {reviewing ? 'Processing...' : 'Approve Submission'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-sage-bg border border-olive/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-sage-text">
                  {detailModal.submission.approval_status === 'APPROVED'
                    ? `Approved${detailModal.submission.reviewed_by_name ? ` by ${detailModal.submission.reviewed_by_name}` : ''}`
                    : 'Pending Admin Approval'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openAuthenticatedPdf(`/submissions/${detailModal.feedback_form_id}/pdf`)}
                    className="btn-secondary py-1 px-2.5 text-xs"
                  >
                    <Download className="w-3.5 h-3.5" />
                    View as PDF
                  </button>
                  <StatusBadge
                    status={
                      detailModal.submission.approval_status === 'APPROVED'
                        ? 'APPROVED'
                        : 'PENDING_APPROVAL'
                    }
                  />
                </div>
              </div>
            )}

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
