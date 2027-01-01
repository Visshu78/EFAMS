import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Clock, Download, FileSpreadsheet, Sparkles } from 'lucide-react';
import { apiRequest, downloadAuthenticatedReport } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  PageHeader,
  ProgressBar,
  formatDate,
  formatDateTime,
} from '../components/ui/SharedComponents';

export const AnalyticsReportsPage: React.FC = () => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const navigate = useNavigate();
  const [data, setData] = useState<any | null>(null);
  const [distributions, setDistributions] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [selectedDistId, setSelectedDistId] = useState<string>('');
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [selectedUserGroupId, setSelectedUserGroupId] = useState<string>('');
  const [summaryDateFrom, setSummaryDateFrom] = useState<string>('');
  const [summaryDateTo, setSummaryDateTo] = useState<string>('');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiResult, setAiResult] = useState<any | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [showAllReports, setShowAllReports] = useState(false);
  const [reportSearch, setReportSearch] = useState('');
  const [selectedRatingEqpt, setSelectedRatingEqpt] = useState<string>('');
  const [hoveredAdminPending, setHoveredAdminPending] = useState<{
    adminName: string;
    items: Array<{ full_name: string; equipment_name: string; pending_count: number }>;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const showAdminPendingTooltip = (e: React.MouseEvent<HTMLElement>, adm: any) => {
    const list = adm.pending_list || [];
    if (adm.pending_count <= 0 || list.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const openUpward = window.innerHeight - rect.bottom < 240;
    setHoveredAdminPending({
      adminName: adm.admin_name,
      items: list,
      left: Math.max(12, Math.min(rect.left - 60, window.innerWidth - 320)),
      top: openUpward ? undefined : rect.bottom + 8,
      bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
    });
  };

  useEffect(() => {
    const base = isSuperAdmin ? '/dashboard/super-admin' : '/dashboard/admin';
    const endpoint = selectedUserGroupId
      ? `${base}?user_id=${encodeURIComponent(selectedUserGroupId)}`
      : base;
    apiRequest(endpoint).then(setData);
  }, [isSuperAdmin, selectedUserGroupId]);

  useEffect(() => {
    apiRequest<{ items: any[] }>('/distributions')
      .then((r) => setDistributions(r.items))
      .catch(() => null);
    apiRequest<{ items: any[] }>('/categories')
      .then((r) => setCategories(r.items))
      .catch(() => null);
  }, [isSuperAdmin]);

  const loadSavedReports = async () => {
    try {
      const res = await apiRequest<{ items: any[] }>('/analytics/ai-summary/reports?limit=100');
      setSavedReports(res.items);
    } catch {
      setSavedReports([]);
    }
  };

  const visibleSavedReports = (showAllReports ? savedReports : savedReports.slice(0, 3)).filter((report) => {
    if (!showAllReports || !reportSearch.trim()) return true;
    const haystack = [
      report.summary_id,
      report.generated_at,
      report.submissions_analyzed,
      ...(report.equipment_covered || []),
      report.summary?.executive_overview,
      ...(report.summary?.common_advantages || []),
      ...(report.summary?.recurring_disadvantages || []),
    ].join(' ').toLowerCase();
    return haystack.includes(reportSearch.trim().toLowerCase());
  });

  useEffect(() => {
    loadSavedReports();
  }, [isSuperAdmin]);

  const handleGenerateAISummary = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest('/analytics/ai-summary', {
        method: 'POST',
        body: JSON.stringify({
          distribution_id: selectedDistId || null,
          category_id: selectedCatId || null,
          user_id: selectedUserGroupId || null,
          date_from: summaryDateFrom || null,
          date_to: summaryDateTo || null,
        }),
      });
      if (!res.summary && res.message) {
        setAiError(res.message);
      } else {
        setAiResult(res);
        await loadSavedReports();
      }
    } catch (err: any) {
      setAiError(err?.message || 'Failed to generate AI summary.');
    } finally {
      setAiLoading(false);
    }
  };

  const regenerateSavedReport = async (report: any) => {
    setSelectedDistId(report.distribution_id || '');
    setSelectedCatId(report.category_id || '');
    setSummaryDateFrom(report.date_from || '');
    setSummaryDateTo(report.date_to || '');
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest('/analytics/ai-summary', {
        method: 'POST',
        body: JSON.stringify({
          distribution_id: report.distribution_id || null,
          category_id: report.category_id || null,
          date_from: report.date_from || null,
          date_to: report.date_to || null,
        }),
      });
      if (!res.summary && res.message) setAiError(res.message);
      else {
        setAiResult(res);
        await loadSavedReports();
      }
    } catch (err: any) {
      setAiError(err?.message || 'Failed to regenerate report.');
    } finally {
      setAiLoading(false);
    }
  };

  const downloadCurrentReport = () => {
    if (!aiResult) return;
    const blob = new Blob([JSON.stringify(aiResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `feedback-report-${String(aiResult.generated_at || new Date().toISOString()).slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const exportReport = (fmt: 'csv' | 'xlsx', statusOnly?: string) => {
    const qs = statusOnly ? `&status=${statusOnly}` : '';
    downloadAuthenticatedReport(
      `/submissions/export?format=${fmt}${qs}`,
      `efams_${statusOnly || 'all'}_report.${fmt}`
    );
  };

  if (!data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-muted">
        Generating analytical reports...
      </div>
    );
  }

  const activeUserGroup = (data.formation_user_groups || []).find(
    (g: any) => g.user_id === selectedUserGroupId
  );
  const eqptTotalSubmitted = (data.equipment_stats || []).reduce(
    (acc: number, e: any) => acc + Number(e.submitted || 0),
    0
  );
  const eqptTotalAll = (data.equipment_stats || []).reduce(
    (acc: number, e: any) => acc + Number(e.total || 0),
    0
  );

  const eqptRatingMap: Record<string, { submissions_count: number; profile: any[] }> =
    data.rating_profile_by_equipment || {};
  const ratedEquipments = Object.keys(eqptRatingMap);
  const activeRatingEqpt =
    selectedRatingEqpt && eqptRatingMap[selectedRatingEqpt]
      ? selectedRatingEqpt
      : ratedEquipments[0] || '';
  const activeRatingEntry = activeRatingEqpt ? eqptRatingMap[activeRatingEqpt] : null;
  const activeRatingProfile = activeRatingEntry ? activeRatingEntry.profile : [];

  const eqptStatsLabeled = (data.equipment_stats || []).map((item: any) => {
    const sub = Number(item.submitted || 0);
    const tot = Number(item.total ?? sub + Number(item.pending || 0));
    const pct = tot > 0 ? Math.round((sub / tot) * 100) : 0;
    return { ...item, progressLabel: `${sub}/${tot} (${pct}%)` };
  });
  const classStatsLabeled = (data.classification_stats || []).map((item: any) => {
    const sub = Number(item.submitted || 0);
    const tot = Number(item.total_quantity ?? sub + Number(item.pending || 0));
    const pct = tot > 0 ? Math.round((sub / tot) * 100) : 0;
    return { ...item, progressLabel: `${sub}/${tot} (${pct}%)` };
  });

  return (
    <div>
      <PageHeader
        title="Analytics & Structured Reports"
        description="Quantitative completion analytics, class breakdowns, pending item reports, and spreadsheet exports."
        actions={
          <>
            <button onClick={() => exportReport('csv')} className="btn-secondary">
              <Download className="w-4 h-4" />
              Full CSV Report
            </button>
            <button onClick={() => exportReport('xlsx')} className="btn-primary">
              <FileSpreadsheet className="w-4 h-4" />
              Full Excel (.xlsx) Report
            </button>
          </>
        }
      />

      {/* Offline AI Executive Feedback Summary Panel with Date Filters & Last-Covered Hint */}
      <div className="card-surface p-5 mb-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-khakiborder">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-olive" />
              <h3 className="text-base font-bold text-ink">AI Feedback Summary</h3>
            </div>
            <p className="text-xs text-muted mt-0.5">
              Filter by distribution, class, or submission date range to synthesize
              submitted evaluations. Generated reports are saved automatically in the report history.
            </p>
          </div>
          <button
            type="button"
            disabled={aiLoading}
            onClick={handleGenerateAISummary}
            className="btn-primary py-2.5 px-6 text-sm font-bold shadow-md hover:shadow-lg ring-2 ring-olive/25 shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            {aiLoading ? 'Generating Report...' : 'Generate Report'}
          </button>
        </div>

        {/* Summary Filters Row: Distribution, Class, Formation/User Group, From Date, To Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="label-text">Distribution</label>
            <select
              value={selectedDistId}
              onChange={(e) => {
                const distId = e.target.value;
                setSelectedDistId(distId);
                if (distId) {
                  const matched = distributions.find((d) => d.id === distId);
                  if (matched?.equipment_category_id) {
                    setSelectedCatId(matched.equipment_category_id);
                  }
                }
              }}
              className="input-field py-1.5 text-xs"
            >
              <option value="">All Distributions</option>
              {distributions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.reference_code} — {d.equipment_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label-text">Class</label>
            <select
              value={selectedCatId}
              onChange={(e) => {
                const catId = e.target.value;
                setSelectedCatId(catId);
                if (selectedDistId && catId) {
                  const curDist = distributions.find((d) => d.id === selectedDistId);
                  if (curDist && curDist.equipment_category_id !== catId) {
                    setSelectedDistId('');
                  }
                }
              }}
              className="input-field py-1.5 text-xs"
            >
              <option value="">All Classes</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label-text">Formation / User Group</label>
            <select
              value={selectedUserGroupId}
              onChange={(e) => setSelectedUserGroupId(e.target.value)}
              className="input-field py-1.5 text-xs font-semibold text-olive"
            >
              <option value="">All Formations / Users</option>
              {(data.formation_user_groups || []).map((g: any) => (
                <option key={g.user_id} value={g.user_id}>
                  {g.full_name}
                  {g.sub_users_count > 0 ? ` (+${g.sub_users_count} Sub-Users)` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label-text">Submissions From Date</label>
            <input
              type="date"
              value={summaryDateFrom}
              onChange={(e) => setSummaryDateFrom(e.target.value)}
              className="input-field py-1.5 text-xs"
            />
          </div>

          <div>
            <label className="label-text">Submissions To Date</label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={summaryDateTo}
                onChange={(e) => setSummaryDateTo(e.target.value)}
                className="input-field py-1.5 text-xs flex-1"
              />
              {(summaryDateFrom || summaryDateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setSummaryDateFrom('');
                    setSummaryDateTo('');
                  }}
                  className="text-xs font-semibold text-crimson underline shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Previous Summary Coverage Hint Banner */}
        {aiResult && aiResult.covered_until_at && (
          <div
            className={`p-3 rounded-md border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
              aiResult.new_submissions_since > 0
                ? 'bg-subtle border-gold text-ink'
                : 'bg-sage-bg/70 border-olive/30 text-sage-text'
            }`}
          >
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-olive shrink-0" />
              <span>
                <strong>Previously generated summary:</strong> Covers{' '}
                <strong>{aiResult.submissions_analyzed}</strong> submission(s) up to{' '}
                <strong>{formatDateTime(aiResult.covered_until_at)}</strong>
                {(aiResult.date_from || aiResult.date_to) && (
                  <span className="text-muted">
                    {' '}
                    (Filter: {aiResult.date_from ? formatDate(aiResult.date_from) : 'Start'} →{' '}
                    {aiResult.date_to ? formatDate(aiResult.date_to) : 'Latest'})
                  </span>
                )}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {aiResult.new_submissions_since > 0 ? (
                <>
                  <span className="px-2 py-0.5 rounded bg-gold/25 text-ink font-bold">
                    {aiResult.new_submissions_since} new submission(s) since{' '}
                    {formatDate(aiResult.covered_until_at)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const isoDay = String(aiResult.covered_until_at).slice(0, 10);
                      setSummaryDateFrom(isoDay);
                      setSummaryDateTo('');
                    }}
                    className="inline-flex items-center gap-1 font-bold text-olive underline"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Filter New Only
                  </button>
                </>
              ) : (
                <span className="font-semibold">
                  Up to date • Generated {formatDateTime(aiResult.generated_at)}
                </span>
              )}
            </div>
          </div>
        )}

        {aiError && (
          <div className="p-3 rounded bg-crimson/10 border border-crimson/40 text-xs font-semibold text-crimson">
            {aiError}
          </div>
        )}

        {aiResult && aiResult.summary && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted bg-subtle px-3.5 py-2 rounded border border-khakiborder">
              <span>
                Analyzed <strong className="text-ink">{aiResult.submissions_analyzed}</strong>{' '}
                locked submissions ({(aiResult.equipment_covered || []).join(', ')})
              </span>
              <div className="flex items-center gap-3">
                <span>Generated in {aiResult.elapsed_seconds}s</span>
                <button type="button" onClick={downloadCurrentReport} className="inline-flex items-center gap-1 text-olive font-bold underline">
                  <Download className="w-3.5 h-3.5" /> Save Report
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded bg-subtle/50 border border-khakiborder">
              <p className="text-xs font-bold uppercase tracking-wider text-olive mb-1">
                Executive Overview
              </p>
              <p className="text-sm text-ink">{aiResult.summary.executive_overview}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-3.5 rounded bg-subtle/50 border border-khakiborder">
                <p className="text-xs font-bold uppercase tracking-wider text-olive mb-2">
                  Common Advantages
                </p>
                <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                  {(aiResult.summary.common_advantages || []).map((item: string, idx: number) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-3.5 rounded bg-subtle/50 border border-khakiborder">
                <p className="text-xs font-bold uppercase tracking-wider text-crimson mb-2">
                  Recurring Disadvantages
                </p>
                <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                  {(aiResult.summary.recurring_disadvantages || []).map(
                    (item: string, idx: number) => (
                      <li key={idx}>{item}</li>
                    )
                  )}
                </ul>
              </div>

              <div className="p-3.5 rounded bg-subtle/50 border border-khakiborder">
                <p className="text-xs font-bold uppercase tracking-wider text-ink mb-2">
                  Priority Recommendations
                </p>
                <ul className="list-disc list-inside text-xs text-ink space-y-1.5">
                  {(aiResult.summary.priority_recommendations || []).map(
                    (item: string, idx: number) => (
                      <li key={idx}>{item}</li>
                    )
                  )}
                </ul>
              </div>
            </div>

            {aiResult.summary.overall_verdict && (
              <div className="p-3 rounded bg-sage-bg border border-olive/30 text-xs font-semibold text-sage-text">
                CO/CSO Verdict: {aiResult.summary.overall_verdict}
              </div>
            )}
          </div>
        )}
      </div>

      <section className="card-surface p-5 mb-6">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-base font-bold text-ink">Saved Reports</h3>
            <p className="text-xs text-muted">Select a previous report to view it, or regenerate it with its original filters.</p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowAllReports((current) => !current);
              setReportSearch('');
            }}
            className="btn-secondary py-2 px-3 text-xs"
          >
            {showAllReports ? 'Show 3 recent' : 'Search all reports'}
          </button>
        </div>
        {showAllReports && savedReports.length > 0 && (
          <div className="mb-3">
            <input
              type="search"
              value={reportSearch}
              onChange={(e) => setReportSearch(e.target.value)}
              placeholder="Search report date, equipment, submission count, or summary..."
              className="input-field"
            />
          </div>
        )}
        {savedReports.length === 0 ? (
          <p className="text-sm text-muted">No reports have been generated yet.</p>
        ) : visibleSavedReports.length === 0 ? (
          <p className="text-sm text-muted">No saved reports match that search.</p>
        ) : (
          <div className="divide-y divide-khakiborder">
            {visibleSavedReports.map((report) => (
              <div key={report.summary_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    const saved = await apiRequest(`/analytics/ai-summary/reports/${report.summary_id}`);
                    setAiResult(saved);
                    setAiError(null);
                  }}
                  className="text-left text-sm font-semibold text-olive underline"
                >
                  Report generated {formatDateTime(report.generated_at)} · {report.submissions_analyzed} submissions
                </button>
                <button
                  type="button"
                  onClick={() => regenerateSavedReport(report)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  Use filters & regenerate
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {isSuperAdmin ? (
        <div className="space-y-6">
          {/* Super Admin: Admin Comparison Table */}
          <div className="card-surface overflow-hidden">
            <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder">
              <h3 className="text-sm font-bold text-ink">
                Admin-Wise Distribution & Submission Performance Matrix
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-subtle border-b border-khakiborder text-xs font-bold uppercase text-muted">
                  <tr>
                    <th className="py-3 px-4">Admin Officer / Formation</th>
                    <th className="py-3 px-4">Users</th>
                    <th className="py-3 px-4">Distributions</th>
                    <th className="py-3 px-4">Equipment Qty</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4">Pending</th>
                    <th className="py-3 px-4 w-44">Completion Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khakiborder">
                  {data.admin_performance.map((a: any) => (
                    <tr key={a.admin_id} className="hover:bg-subtle/40">
                      <td className="py-3 px-4">
                        <p className="font-bold text-ink">{a.admin_name}</p>
                        <p className="text-xs text-muted">{a.unit_designation}</p>
                      </td>
                      <td className="py-3 px-4 tabular-nums">{a.users_count}</td>
                      <td className="py-3 px-4 tabular-nums font-semibold">
                        {a.distributions_count}
                      </td>
                      <td className="py-3 px-4 tabular-nums font-semibold">
                        {a.equipment_quantity}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-olive font-bold">
                        {a.submitted_count}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-crimson font-bold">
                        {a.pending_count > 0 ? (
                          <span
                            onMouseEnter={(e) => showAdminPendingTooltip(e, a)}
                            onMouseLeave={() => setHoveredAdminPending(null)}
                            className="inline-flex items-center -ml-1.5 px-1.5 py-0.5 rounded-md underline cursor-pointer hover:bg-crimson/10 transition-colors"
                          >
                            {a.pending_count}
                          </span>
                        ) : (
                          <span className="inline-flex items-center text-muted font-semibold">0</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <ProgressBar percentage={a.completion_percentage} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Formation / User Group Filter Bar right above the Charts */}
          {(data.formation_user_groups || []).length > 0 && (
            <div
              id="analytics-charts-section"
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-xl bg-surface border border-khakiborder/80 shadow-card"
            >
              <div>
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Formation / User Group Filter
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  Filter the charts below by a specific Formation User (automatically includes all Sub-Users under them).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={selectedUserGroupId}
                  onChange={(e) => setSelectedUserGroupId(e.target.value)}
                  className="rounded-lg border border-olive/35 bg-surface px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-olive/25"
                >
                  <option value="">All Formations / Users</option>
                  {(data.formation_user_groups || []).map((g: any) => (
                    <option key={g.user_id} value={g.user_id}>
                      {g.full_name}
                      {g.sub_users_count > 0 ? ` (+${g.sub_users_count} Sub-Users)` : ''} ({g.submitted_count}/{g.assigned_count})
                    </option>
                  ))}
                </select>
                {selectedUserGroupId && (
                  <button
                    type="button"
                    onClick={() => setSelectedUserGroupId('')}
                    className="text-xs font-semibold text-crimson underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 2x2 Executive Visual Analytics Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 1. CO/CSO Operational Rating Radar (Equipment-Specific) */}
            <div className="lg:col-span-6 card-surface p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Equipment Rating Profile (Out of 5)
                </h3>
                {ratedEquipments.length > 0 && (
                  <select
                    value={activeRatingEqpt}
                    onChange={(e) => setSelectedRatingEqpt(e.target.value)}
                    className="rounded-lg border border-olive/35 bg-surface px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-olive/25 sm:max-w-[260px]"
                  >
                    {ratedEquipments.map((eq) => (
                      <option key={eq} value={eq}>
                        {eq}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted mb-4">
                {activeRatingEntry ? (
                  <>
                    <span>
                      Mean scores for{' '}
                      <span className="font-semibold text-ink">{activeRatingEqpt}</span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[11px] tabular-nums">
                      {activeRatingEntry.submissions_count} Submission
                      {activeRatingEntry.submissions_count === 1 ? '' : 's'}
                    </span>
                    {activeUserGroup && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg/70 text-olive border border-olive/20 font-semibold text-[11px]">
                        {activeUserGroup.full_name}
                      </span>
                    )}
                  </>
                ) : (
                  <span>Select an equipment to inspect its 1–5 evaluation scores</span>
                )}
              </div>
              <div className="h-72">
                {activeRatingProfile.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={activeRatingProfile} outerRadius="76%">
                      <PolarGrid stroke="#D8D2C3" />
                      <PolarAngleAxis dataKey="parameter" tick={{ fontSize: 12, fontWeight: 600, fill: '#1B2118' }} />
                      <PolarRadiusAxis
                        angle={30}
                        domain={[0, 5]}
                        tickCount={6}
                        tick={{ fontSize: 10, fill: '#52594E' }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FAF9F5',
                          borderColor: '#D8D2C3',
                          fontSize: '12px',
                        }}
                      />
                      <Radar
                        name="Mean Rating (/5)"
                        dataKey="average"
                        stroke="#3F4A36"
                        fill="#D4AF37"
                        fillOpacity={0.45}
                        strokeWidth={2}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-muted">
                    No 1–5 ratings submitted yet.
                  </div>
                )}
              </div>
            </div>

            {/* 2. Equipment-Wise Feedback Progress */}
            <div className="lg:col-span-6 card-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Equipment-Wise Feedback Progress
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg text-olive border border-olive/30 font-bold text-[11px] tabular-nums">
                    {eqptTotalSubmitted} / {eqptTotalAll} Submissions
                  </span>
                  {activeUserGroup && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg/70 text-olive border border-olive/20 font-semibold text-[11px]">
                      {activeUserGroup.full_name}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted mb-4">
                {activeUserGroup
                  ? `Submitted vs pending feedback forms under ${activeUserGroup.full_name}`
                  : 'Submitted vs pending feedback forms per inducted equipment'}
              </p>
              <div className="max-h-72 overflow-y-auto pr-1">
                <div style={{ height: Math.max(272, eqptStatsLabeled.length * 52) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={eqptStatsLabeled} layout="vertical" margin={{ left: 10, right: 86 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#52594E' }} />
                      <YAxis
                        dataKey="equipment"
                        type="category"
                        width={155}
                        tick={{ fontSize: 12, fontWeight: 600, fill: '#1B2118' }}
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
                      <Bar dataKey="submitted" name="Submitted" stackId="a" fill="#4A7C59" maxBarSize={28} />
                      <Bar
                        dataKey="pending"
                        name="Pending"
                        stackId="a"
                        fill="#B84A39"
                        maxBarSize={28}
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

            {/* 3. Equipment Class Collection Progress (Full-Width Enhanced) */}
            <div className="lg:col-span-12 card-surface p-5">
              <h3 className="text-base font-bold text-ink tracking-tight">
                Equipment Class Collection Progress
              </h3>
              <p className="text-xs text-muted mb-4">
                Submitted vs pending assessments grouped by equipment class
              </p>
              <div className="max-h-80 overflow-y-auto pr-1">
                <div style={{ height: Math.max(250, classStatsLabeled.length * 52) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={classStatsLabeled} layout="vertical" margin={{ left: 12, right: 86 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#52594E' }} />
                      <YAxis
                        dataKey="classification"
                        type="category"
                        width={200}
                        tick={{ fontSize: 12, fontWeight: 600, fill: '#1B2118' }}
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
                        radius={[0, 3, 3, 0]}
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
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Admin: Distribution-Wise Progress Report */}
          <div className="card-surface overflow-hidden">
            <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder">
              <h3 className="text-sm font-bold text-ink">Distribution-Wise Progress Report</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-subtle border-b border-khakiborder text-xs font-bold uppercase text-muted">
                  <tr>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Equipment</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Total Qty</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4">Pending</th>
                    <th className="py-3 px-4 w-44">Completion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khakiborder">
                  {data.distribution_progress.map((d: any) => (
                    <tr key={d.id} className="hover:bg-subtle/40">
                      <td className="py-3 px-4 tabular-nums font-bold text-olive">
                        <button
                          onClick={() => navigate(`/admin/distributions/${d.id}`)}
                          className="underline"
                        >
                          {d.reference_code}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-semibold text-ink">{d.equipment_name}</td>
                      <td className="py-3 px-4 text-xs text-muted">{d.classification}</td>
                      <td className="py-3 px-4 tabular-nums font-bold">{d.total_quantity}</td>
                      <td className="py-3 px-4 tabular-nums text-olive font-bold">{d.submitted}</td>
                      <td className="py-3 px-4 tabular-nums text-crimson font-bold">
                        <button
                          onClick={() =>
                            navigate(`/admin/distributions/${d.id}?status=OUTSTANDING`)
                          }
                          className="underline"
                        >
                          {d.pending}
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <ProgressBar percentage={d.completion_percentage} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Formation / User Group Filter Bar right above the Charts */}
          {(data.formation_user_groups || []).length > 0 && (
            <div
              id="analytics-charts-section"
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 rounded-xl bg-surface border border-khakiborder/80 shadow-card"
            >
              <div>
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Formation / User Group Filter
                </h3>
                <p className="text-xs text-muted mt-0.5">
                  Filter the charts below by a specific Formation User (automatically includes all Sub-Users under them).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={selectedUserGroupId}
                  onChange={(e) => setSelectedUserGroupId(e.target.value)}
                  className="rounded-lg border border-olive/35 bg-surface px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-olive/25"
                >
                  <option value="">All Formations / Users</option>
                  {(data.formation_user_groups || []).map((g: any) => (
                    <option key={g.user_id} value={g.user_id}>
                      {g.full_name}
                      {g.sub_users_count > 0 ? ` (+${g.sub_users_count} Sub-Users)` : ''} ({g.submitted_count}/{g.assigned_count})
                    </option>
                  ))}
                </select>
                {selectedUserGroupId && (
                  <button
                    type="button"
                    onClick={() => setSelectedUserGroupId('')}
                    className="text-xs font-semibold text-crimson underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Admin 2-Panel Visual Charts: CO/CSO Rating Radar + Equipment Progress */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 card-surface p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Equipment Rating Profile (Out of 5)
                </h3>
                {ratedEquipments.length > 0 && (
                  <select
                    value={activeRatingEqpt}
                    onChange={(e) => setSelectedRatingEqpt(e.target.value)}
                    className="rounded-lg border border-olive/35 bg-surface px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-olive/25 sm:max-w-[260px]"
                  >
                    {ratedEquipments.map((eq) => (
                      <option key={eq} value={eq}>
                        {eq}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted mb-4">
                {activeRatingEntry ? (
                  <>
                    <span>
                      Mean scores for{' '}
                      <span className="font-semibold text-ink">{activeRatingEqpt}</span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[11px] tabular-nums">
                      {activeRatingEntry.submissions_count} Submission
                      {activeRatingEntry.submissions_count === 1 ? '' : 's'}
                    </span>
                    {activeUserGroup && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg/70 text-olive border border-olive/20 font-semibold text-[11px]">
                        {activeUserGroup.full_name}
                      </span>
                    )}
                  </>
                ) : (
                  <span>Select an equipment to inspect its 1–5 evaluation scores</span>
                )}
              </div>
              <div className="h-60">
                {activeRatingProfile.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <RadarChart data={activeRatingProfile} outerRadius="72%">
                      <PolarGrid stroke="#D8D2C3" />
                      <PolarAngleAxis dataKey="parameter" tick={{ fontSize: 11, fill: '#1B2118' }} />
                      <PolarRadiusAxis angle={30} domain={[0, 5]} tickCount={6} tick={{ fontSize: 10, fill: '#52594E' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#FAF9F5',
                          borderColor: '#D8D2C3',
                          fontSize: '12px',
                        }}
                      />
                      <Radar
                        name="Mean Rating (/5)"
                        dataKey="average"
                        stroke="#3F4A36"
                        fill="#D4AF37"
                        fillOpacity={0.45}
                        strokeWidth={2}
                      />
                    </RadarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-muted">
                    No 1–5 ratings submitted yet.
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 card-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <h3 className="text-base font-bold text-ink tracking-tight">
                  Equipment-Wise Feedback Progress
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg text-olive border border-olive/30 font-bold text-[11px] tabular-nums">
                    {eqptTotalSubmitted} / {eqptTotalAll} Submissions
                  </span>
                  {activeUserGroup && (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-sage-bg/70 text-olive border border-olive/20 font-semibold text-[11px]">
                      {activeUserGroup.full_name}
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs text-muted mb-4">
                {activeUserGroup
                  ? `Submitted vs pending feedback forms under ${activeUserGroup.full_name}`
                  : 'Submitted vs pending feedback forms across all distributions'}
              </p>
              <div className="max-h-72 overflow-y-auto pr-1">
                <div style={{ height: Math.max(240, eqptStatsLabeled.length * 48) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={eqptStatsLabeled} layout="vertical" margin={{ left: 10, right: 82 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" horizontal={false} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#52594E' }} />
                      <YAxis
                        dataKey="equipment"
                        type="category"
                        width={145}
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
                        radius={[0, 3, 3, 0]}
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
          </div>

          {/* Admin: Formation / User-Group Rolled-Up Completion Table */}
          <div className="card-surface overflow-hidden">
            <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  Formation / User-Group Feedback Completion Report
                </h3>
                <p className="text-xs text-muted">
                  Counts include each Formation User rolled up with all Sub-Users under them.
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-subtle border-b border-khakiborder text-xs font-bold uppercase text-muted">
                  <tr>
                    <th className="py-3 px-4">Formation / User Group</th>
                    <th className="py-3 px-4">Sub-Users</th>
                    <th className="py-3 px-4">Assigned</th>
                    <th className="py-3 px-4">Submitted</th>
                    <th className="py-3 px-4">Pending</th>
                    <th className="py-3 px-4 w-44">Completion Rate</th>
                    <th className="py-3 px-4 text-right">Focus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-khakiborder">
                  {(data.formation_user_groups || []).map((g: any) => (
                    <tr
                      key={g.user_id}
                      className={
                        selectedUserGroupId === g.user_id
                          ? 'bg-sage-bg/50'
                          : 'hover:bg-subtle/40'
                      }
                    >
                      <td className="py-3 px-4">
                        <p className="font-bold text-ink">{g.full_name}</p>
                        <p className="text-xs text-muted">@{g.username}</p>
                      </td>
                      <td className="py-3 px-4 tabular-nums text-xs text-muted font-semibold">
                        {g.sub_users_count}
                      </td>
                      <td className="py-3 px-4 tabular-nums font-semibold">{g.assigned_count}</td>
                      <td className="py-3 px-4 tabular-nums text-olive font-bold">
                        {g.submitted_count}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-crimson font-bold">
                        {g.pending_count}
                      </td>
                      <td className="py-3 px-4">
                        <ProgressBar percentage={g.completion_percentage} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            const nextId = selectedUserGroupId === g.user_id ? '' : g.user_id;
                            setSelectedUserGroupId(nextId);
                            if (nextId) {
                              document
                                .getElementById('analytics-charts-section')
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }
                          }}
                          className={
                            selectedUserGroupId === g.user_id
                              ? 'btn-primary py-1 px-2.5 text-xs'
                              : 'btn-secondary py-1 px-2.5 text-xs'
                          }
                        >
                          {selectedUserGroupId === g.user_id ? 'Showing Group' : 'View Graphs'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {hoveredAdminPending && (
        <div
          style={{
            left: hoveredAdminPending.left,
            ...(hoveredAdminPending.top !== undefined ? { top: hoveredAdminPending.top } : {}),
            ...(hoveredAdminPending.bottom !== undefined ? { bottom: hoveredAdminPending.bottom } : {}),
          }}
          className="fixed z-50 w-76 max-h-72 overflow-y-auto rounded-xl bg-surface border border-khakiborder shadow-elevated p-3.5 pointer-events-none"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-crimson mb-2">
            Pending Forms — {hoveredAdminPending.adminName}
          </p>
          <ul className="space-y-1.5">
            {hoveredAdminPending.items.map((item, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between gap-2 text-xs border-b border-khakiborder/40 last:border-0 pb-1 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink truncate">{item.full_name}</p>
                  {item.equipment_name && (
                    <p className="text-[10px] text-muted truncate">{item.equipment_name}</p>
                  )}
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-crimson/10 text-crimson font-bold text-[11px] tabular-nums">
                  {item.pending_count} pending
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
