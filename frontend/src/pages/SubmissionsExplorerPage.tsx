import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Eye, FileSpreadsheet, Filter, Search } from 'lucide-react';
import { apiRequest, downloadAuthenticatedReport } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { DynamicFormRenderer } from '../components/forms/DynamicFormRenderer';
import {
  EmptyState,
  Modal,
  PageHeader,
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
  const [distFilter, setDistFilter] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [tmplFilter, setTmplFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);

  const [detailModal, setDetailModal] = useState<any | null>(null);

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
    const rec = await apiRequest(`/submissions/${formId}`);
    setDetailModal(rec);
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
      <div className="card-surface p-4 mb-5 space-y-4">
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
              <option value="">All Classifications</option>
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
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-chrome border-b border-khakiborder text-xs font-bold uppercase tracking-wider text-ink">
                <th className="py-3 px-4">Equipment Unit</th>
                <th className="py-3 px-4">Classification</th>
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
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="py-3 px-4 text-xs text-muted whitespace-nowrap">
                    {formatDateTime(r.submitted_at)}
                  </td>
                  <td className="py-3 px-4 text-right">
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
      )}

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
          <DynamicFormRenderer
            schema={detailModal.template_version.schema_json}
            value={detailModal.submission.response_json.sections}
            readOnly
          />
        )}
      </Modal>
    </div>
  );
};
