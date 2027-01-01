import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderKanban,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  apiRequest,
  downloadAuthenticatedReport,
  openAuthenticatedPdf,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { DynamicFormRenderer } from '../../components/forms/DynamicFormRenderer';
import {
  ConfirmActionModal,
  EmptyState,
  Modal,
  PageHeader,
  ProgressBar,
  StatusBadge,
  formatDateTime,
} from '../../components/ui/SharedComponents';

export const EquipmentManagementPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedEquipment, setSelectedEquipment] = useState<string | null>(
    searchParams.get('equipment')
  );

  const [detailModal, setDetailModal] = useState<any | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [inlineReviewModal, setInlineReviewModal] = useState<{
    formId: string;
    decision: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [summaryUserId, setSummaryUserId] = useState<string>('');
  const [eqAiLoading, setEqAiLoading] = useState<boolean>(false);
  const [eqAiResult, setEqAiResult] = useState<any | null>(null);
  const [eqAiError, setEqAiError] = useState<string | null>(null);

  useEffect(() => {
    setSummaryUserId('');
    setEqAiResult(null);
    setEqAiError(null);
  }, [selectedEquipment]);

  const loadItems = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set('category_id', categoryFilter);
      if (statusFilter) qs.set('status', statusFilter);
      if (search) qs.set('search', search);
      const res = await apiRequest<{ items: any[] }>(`/equipment-items?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [categoryFilter, statusFilter]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/categories')
      .then((r) => setCategories(r.items))
      .catch(() => null);
  }, [isSuperAdmin]);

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
            items: any[];
            submitted: number;
          }
        >;
        parentUsers: Set<string>;
        subUsers: Set<string>;
        total: number;
        submitted: number;
      }
    >();

    for (const it of items) {
      const eqName = it.equipment_name || 'Unnamed Equipment';
      if (!map.has(eqName)) {
        map.set(eqName, {
          equipment_name: eqName,
          classes: new Set<string>(),
          distributions: new Map(),
          parentUsers: new Set<string>(),
          subUsers: new Set<string>(),
          total: 0,
          submitted: 0,
        });
      }
      const grp = map.get(eqName)!;
      if (it.category_name) grp.classes.add(it.category_name);
      if (it.assigned_user_id) {
        if (it.assigned_user_parent_id) {
          grp.subUsers.add(it.assigned_user_id);
          grp.parentUsers.add(it.assigned_user_parent_id);
        } else {
          grp.parentUsers.add(it.assigned_user_id);
        }
      }
      grp.total += 1;
      if (it.form_status === 'SUBMITTED') grp.submitted += 1;

      const dKey = it.distribution_id || 'unknown';
      if (!grp.distributions.has(dKey)) {
        grp.distributions.set(dKey, {
          distribution_id: dKey,
          distribution_reference: it.distribution_reference || '',
          distribution_name: it.distribution_name || it.distribution_reference || 'Distribution',
          items: [],
          submitted: 0,
        });
      }
      const dGrp = grp.distributions.get(dKey)!;
      dGrp.items.push(it);
      if (it.form_status === 'SUBMITTED') dGrp.submitted += 1;
    }

    return Array.from(map.values())
      .map((g) => {
        const uCnt = g.parentUsers.size;
        const sCnt = g.subUsers.size;
        const parts: string[] = [];
        if (uCnt > 0) parts.push(`${uCnt} ${uCnt === 1 ? 'User' : 'Users'}`);
        if (sCnt > 0) parts.push(`${sCnt} ${sCnt === 1 ? 'Sub-User' : 'Sub-Users'}`);
        return {
          equipment_name: g.equipment_name,
          class_label: Array.from(g.classes).join(', ') || '—',
          distributions: Array.from(g.distributions.values()),
          users_count: uCnt,
          sub_users_count: sCnt,
          people_summary: parts.length > 0 ? parts.join(' • ') : 'Unassigned',
          total: g.total,
          submitted: g.submitted,
          completion_percentage: g.total > 0 ? Math.round((g.submitted / g.total) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => a.equipment_name.localeCompare(b.equipment_name));
  }, [items]);

  const activeEquipmentGroup = useMemo(
    () =>
      selectedEquipment
        ? equipmentGroups.find((g) => g.equipment_name === selectedEquipment) || null
        : null,
    [equipmentGroups, selectedEquipment]
  );

  const activeEquipmentUsers = useMemo(() => {
    if (!activeEquipmentGroup) return [];
    const map = new Map<string, string>();
    for (const dist of activeEquipmentGroup.distributions) {
      for (const it of dist.items) {
        if (it.assigned_user_id && it.assigned_user_name) {
          map.set(it.assigned_user_id, it.assigned_user_name);
        }
      }
    }
    return Array.from(map.entries())
      .map(([id, full_name]) => ({ id, full_name }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [activeEquipmentGroup]);

  const openSubmissionDetail = async (formId: string) => {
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
      loadItems();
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
      alert('Please enter a short reason before rejecting so the user knows what to revise.');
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
      loadItems();
      window.dispatchEvent(new Event('parakh:notifications-updated'));
    } catch (err: any) {
      alert(err?.message || 'Unable to process review decision.');
    } finally {
      setReviewing(false);
    }
  };

  const handleExport = async (fmt: 'csv' | 'xlsx') => {
    const qs = new URLSearchParams();
    if (categoryFilter) qs.set('category_id', categoryFilter);
    if (statusFilter) qs.set('status', statusFilter);
    if (search) qs.set('search', search);
    const q = qs.toString();
    await downloadAuthenticatedReport(
      `/submissions/export?format=${fmt}${q ? `&${q}` : ''}`,
      `parakh_equipment_feedback.${fmt}`
    );
  };

  const handleGenerateEquipmentSummary = async () => {
    if (!activeEquipmentGroup) return;
    setEqAiLoading(true);
    setEqAiError(null);
    try {
      const res = await apiRequest('/analytics/ai-summary', {
        method: 'POST',
        body: JSON.stringify({
          equipment_name: activeEquipmentGroup.equipment_name,
          user_id: summaryUserId || null,
        }),
      });
      if (!res.summary && res.message) {
        setEqAiResult(null);
        setEqAiError(res.message);
      } else {
        setEqAiResult(res);
      }
    } catch (err: any) {
      setEqAiError(err?.message || 'Unable to generate equipment summary.');
    } finally {
      setEqAiLoading(false);
    }
  };

  const activeEvaluatorStats = useMemo(() => {
    if (!activeEquipmentGroup) return [];
    const byUser = new Map<string, { evaluator: string; submitted: number; pending: number; total: number }>();
    for (const dist of activeEquipmentGroup.distributions) {
      for (const it of dist.items) {
        const name = it.assigned_user_name || 'Unassigned';
        const cur = byUser.get(name) || { evaluator: name, submitted: 0, pending: 0, total: 0 };
        cur.total += 1;
        if (it.form_status === 'SUBMITTED') {
          cur.submitted += 1;
        } else {
          cur.pending += 1;
        }
        byUser.set(name, cur);
      }
    }
    return Array.from(byUser.values())
      .map((u) => ({
        ...u,
        progressLabel: `${u.submitted}/${u.total} (${u.total > 0 ? Math.round((u.submitted / u.total) * 100) : 0}%)`,
      }))
      .sort((a, b) => b.total - a.total);
  }, [activeEquipmentGroup]);

  return (
    <div>
      <PageHeader
        title={isSuperAdmin ? 'Equipment & Submissions' : 'Equipment'}
        description="Inspect equipment progress, generate AI summaries, review submissions, and manage unit assignments."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => handleExport('csv')} className="btn-secondary py-1.5 px-3 text-xs">
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button onClick={() => handleExport('xlsx')} className="btn-secondary py-1.5 px-3 text-xs">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </button>
          </div>
        }
      />

      <div className="mb-5 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="relative sm:col-span-2">
          <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadItems()}
            placeholder="Search equipment name, identifier, or serial number..."
            className="input-field pl-9"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="input-field"
        >
          <option value="">All Classes</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field"
        >
          <option value="">All Statuses</option>
          <option value="OUTSTANDING">Pending</option>
          <option value="SUBMITTED">Submitted</option>
        </select>
      </div>

      {loading ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading equipment units...
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="No Equipment Units Found"
          description="Equipment items are automatically generated when distributions are created."
        />
      ) : activeEquipmentGroup ? (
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
                    {activeEquipmentGroup.people_summary}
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

            {/* Visual Graphs for Selected Equipment */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 card-surface p-5">
                <h3 className="text-sm font-bold text-ink">Evaluator-Wise Progress</h3>
                <p className="text-xs text-muted mb-4">
                  Submitted vs pending forms per assigned evaluator for {activeEquipmentGroup.equipment_name}
                </p>
                <div className="max-h-64 overflow-y-auto pr-1">
                  <div style={{ height: Math.max(190, activeEvaluatorStats.length * 46) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeEvaluatorStats} layout="vertical" margin={{ left: 10, right: 82 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#52594E' }} />
                        <YAxis
                          dataKey="evaluator"
                          type="category"
                          width={135}
                          tick={{ fontSize: 11, fontWeight: 600, fill: '#1B2118' }}
                        />
                        <Tooltip
                          cursor={{ fill: '#EFECE2', opacity: 0.7 }}
                          contentStyle={{
                            backgroundColor: '#FAF9F5',
                            borderColor: '#D8D2C3',
                            fontSize: '12px',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Bar dataKey="submitted" name="Submitted" stackId="a" fill="#4A7C59" maxBarSize={26} />
                        <Bar
                          dataKey="pending"
                          name="Pending"
                          stackId="a"
                          fill="#B84A39"
                          maxBarSize={26}
                          radius={[0, 4, 4, 0]}
                        >
                          <LabelList
                            dataKey="progressLabel"
                            position="right"
                            offset={8}
                            style={{ fontSize: 11, fontWeight: 700, fill: '#1B2118' }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 card-surface p-5">
                <h3 className="text-sm font-bold text-ink">Submission Status</h3>
                <p className="text-xs text-muted mb-4">
                  Submitted vs pending units ({activeEquipmentGroup.total} total)
                </p>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={[
                          { name: 'Submitted', value: activeEquipmentGroup.submitted },
                          {
                            name: 'Pending',
                            value: Math.max(0, activeEquipmentGroup.total - activeEquipmentGroup.submitted),
                          },
                        ]}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={76}
                        paddingAngle={3}
                      >
                        <Cell fill="#4A7C59" />
                        <Cell fill="#B84A39" />
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FAF9F5',
                          borderColor: '#D8D2C3',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Equipment AI Summary Card (Scoped to Selected Equipment + Optional User/Group) */}
            <div className="card-surface p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-olive" />
                    AI Feedback Summary — {activeEquipmentGroup.equipment_name}
                  </h3>
                  <p className="text-xs text-muted mt-0.5">
                    Generate an offline summary for all evaluators or isolate feedback submitted under a specific user (including their sub-users).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={summaryUserId}
                    onChange={(e) => setSummaryUserId(e.target.value)}
                    className="rounded-lg border border-olive/40 bg-sage-bg/80 px-3 py-1.5 text-xs font-semibold text-olive focus:outline-none focus:ring-2 focus:ring-olive/30"
                  >
                    <option value="">All Evaluators</option>
                    {activeEquipmentUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={eqAiLoading}
                    onClick={handleGenerateEquipmentSummary}
                    className="btn-primary py-1.5 px-3.5 text-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {eqAiLoading ? 'Generating...' : 'Generate Summary'}
                  </button>
                </div>
              </div>

              {eqAiError && (
                <div className="p-3 rounded-lg bg-crimson/10 border border-crimson/35 text-xs font-semibold text-crimson">
                  {eqAiError}
                </div>
              )}

              {eqAiResult && eqAiResult.summary && (
                <div className="space-y-3 pt-1">
                  <div className="text-xs text-muted bg-subtle px-3.5 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Analyzed <strong className="text-ink">{eqAiResult.submissions_analyzed}</strong>{' '}
                      submitted form(s)
                      {summaryUserId
                        ? ` under ${activeEquipmentUsers.find((u) => u.id === summaryUserId)?.full_name || 'selected user'}`
                        : ` across all evaluators`}
                    </span>
                    <span>Generated in {eqAiResult.elapsed_seconds}s</span>
                  </div>

                  <div className="border-l-2 border-olive/40 pl-3.5 py-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-olive mb-1">
                      Executive Overview
                    </p>
                    <p className="text-sm text-ink leading-relaxed">
                      {eqAiResult.summary.executive_overview}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-3.5 rounded-xl bg-subtle/60">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-olive mb-2">
                        Common Advantages
                      </p>
                      <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                        {(eqAiResult.summary.common_advantages || []).map((item: string, idx: number) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3.5 rounded-xl bg-subtle/60">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-crimson mb-2">
                        Recurring Disadvantages
                      </p>
                      <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                        {(eqAiResult.summary.recurring_disadvantages || []).map((item: string, idx: number) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3.5 rounded-xl bg-subtle/60">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-ink mb-2">
                        Priority Recommendations
                      </p>
                      <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                        {(eqAiResult.summary.priority_recommendations || []).map((item: string, idx: number) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {eqAiResult.summary.overall_verdict && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-sage-bg/80 text-xs font-semibold text-sage-text">
                      Verdict: {eqAiResult.summary.overall_verdict}
                    </div>
                  )}
                </div>
              )}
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
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `${
                                isSuperAdmin ? '/super-admin/distributions' : '/admin/distributions'
                              }/${dist.distribution_id}`
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-sm font-bold text-ink hover:text-olive"
                        >
                          <span>{dist.distribution_name}</span>
                          {dist.distribution_reference &&
                            dist.distribution_reference !== dist.distribution_name && (
                              <span className="font-mono text-xs font-normal text-muted">
                                ({dist.distribution_reference})
                              </span>
                            )}
                          <ExternalLink className="w-3.5 h-3.5 text-olive" />
                        </button>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-ink tabular-nums">
                      {dist.submitted} / {dist.items.length} Completed ({distPct}%)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[720px]">
                      <thead>
                        <tr className="bg-subtle/60 border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-muted">
                          <th className="py-2.5 px-4">Person Giving Feedback</th>
                          <th className="py-2.5 px-4">Equipment Identifier</th>
                          <th className="py-2.5 px-4">Serial No.</th>
                          <th className="py-2.5 px-4">Feedback Status</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-khakiborder text-sm">
                        {dist.items.map((it) => (
                          <tr key={it.equipment_item_id} className="hover:bg-subtle/40">
                            <td className="py-2.5 px-4 text-xs">
                              {it.assigned_user_name ? (
                                <span className="font-semibold text-ink">
                                  {it.assigned_user_name}
                                </span>
                              ) : (
                                <span className="text-crimson font-semibold">Unassigned</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono font-bold text-ink text-xs">
                              {it.equipment_identifier}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-xs text-muted">
                              {it.serial_number || '—'}
                            </td>
                            <td className="py-2.5 px-4">
                              <StatusBadge
                                status={
                                  it.form_status === 'SUBMITTED'
                                    ? it.approval_status === 'APPROVED'
                                      ? 'APPROVED'
                                      : 'PENDING_APPROVAL'
                                    : it.form_status
                                }
                              />
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {it.form_status === 'SUBMITTED' ? (
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {it.approval_status !== 'APPROVED' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={reviewing}
                                        onClick={() =>
                                          setInlineReviewModal({
                                            formId: it.feedback_form_id,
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
                                            formId: it.feedback_form_id,
                                            decision: 'REJECT',
                                          })
                                        }
                                        className="btn-danger py-1 px-2.5 text-xs"
                                      >
                                        Reject
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openSubmissionDetail(it.feedback_form_id)}
                                    className="btn-secondary py-1 px-2.5 text-xs"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    View Submission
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
                  <th className="py-3 px-4">Units (Completed / Total)</th>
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
                    <td className="py-3.5 px-4 font-bold text-ink hover:text-olive">
                      {grp.equipment_name}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-muted">{grp.class_label}</td>
                    <td className="py-3.5 px-4 font-semibold tabular-nums text-ink">
                      {grp.distributions.length}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <Users className="w-3.5 h-3.5 text-olive shrink-0" />
                        {grp.people_summary}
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
