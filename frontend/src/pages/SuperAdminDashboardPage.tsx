import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Clock,
  FolderKanban,
  UserCog,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  KpiCard,
  PageHeader,
  StatusBadge,
  formatDateTime,
} from '../components/ui/SharedComponents';

const PIE_COLORS = ['#4A7C59', '#B84A39'];

export const SuperAdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any | null>(null);
  const [hoveredPending, setHoveredPending] = useState<{
    equipmentName: string;
    users: Array<{ full_name: string; unit_designation?: string; pending_count: number }>;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const showPendingTooltip = (e: React.MouseEvent<HTMLElement>, dist: any) => {
    const users = dist.pending_users || [];
    if (dist.pending <= 0 || users.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const openUpward = window.innerHeight - rect.bottom < 240;
    setHoveredPending({
      equipmentName: dist.equipment_name,
      users,
      left: Math.max(12, Math.min(rect.left - 40, window.innerWidth - 310)),
      top: openUpward ? undefined : rect.bottom + 8,
      bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
    });
  };

  useEffect(() => {
    apiRequest('/dashboard/super-admin').then(setData);
  }, []);

  if (!data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-muted">
        Loading dashboard...
      </div>
    );
  }

  const { kpis } = data;
  const allDistributions: any[] = data.recent_distributions || [];
  const totalDistributions = Number(kpis.total_distributions || allDistributions.length || 0);
  const completedDistributions = allDistributions.filter(
    (d) => d.status === 'COMPLETED' || (d.total_quantity > 0 && d.pending === 0)
  ).length;
  const pendingDistributions = Math.max(0, totalDistributions - completedDistributions);
  const distCompletionPct =
    totalDistributions > 0
      ? Math.round((completedDistributions / totalDistributions) * 1000) / 10
      : 0;

  const statusPieData = [
    { name: 'Completed Distributions', value: completedDistributions },
    { name: 'Pending Distributions', value: pendingDistributions },
  ];

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Summary of formations, distributions, and equipment feedback submissions."
      />

      {/* 4 Clean Consolidated Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <KpiCard
          label="Admins & Users"
          value={kpis.total_admins}
          subtext={`${kpis.total_users} Field Users • ${kpis.total_templates} Forms`}
          icon={<UserCog className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/admins')}
        />
        <KpiCard
          label="Total Distributions"
          value={totalDistributions}
          subtext="Across all branch admins"
          icon={<FolderKanban className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/distributions')}
        />
        <KpiCard
          label="Completed Distributions"
          value={completedDistributions}
          subtext={`${distCompletionPct}% Distributions Done`}
          icon={<CheckCircle2 className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/distributions')}
        />
        <KpiCard
          label="Pending Distributions"
          value={pendingDistributions}
          subtext="Click to inspect pending distributions"
          accent="crimson"
          icon={<Clock className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/distributions')}
        />
      </div>

      {/* 2 Clear Visual Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <div className="lg:col-span-7 card-surface p-5">
          <div className="mb-4">
            <h3 className="text-base font-bold text-ink tracking-tight">Progress by Formation Admin</h3>
            <p className="text-xs text-muted">Submitted vs pending feedback forms per branch admin</p>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.admin_performance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" />
                <XAxis dataKey="admin_name" tick={{ fontSize: 11, fill: '#52594E' }} />
                <YAxis tick={{ fontSize: 11, fill: '#52594E' }} />
                <Tooltip
                  cursor={{ fill: '#EFECE2', opacity: 0.7 }}
                  contentStyle={{
                    backgroundColor: '#FAF9F5',
                    borderColor: '#D8D2C3',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar
                  dataKey="submitted_count"
                  name="Submitted"
                  stackId="a"
                  fill="#4A7C59"
                  maxBarSize={52}
                />
                <Bar
                  dataKey="pending_count"
                  name="Pending"
                  stackId="a"
                  fill="#B84A39"
                  maxBarSize={52}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 card-surface p-5">
          <h3 className="text-base font-bold text-ink tracking-tight">Distribution Status</h3>
          <p className="text-xs text-muted mb-4">Completed vs Pending distributions across all branches</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={statusPieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                >
                  {statusPieData.map((_, index) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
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

      {/* Recent Distributions & Submissions Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card-surface overflow-hidden">
          <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Recent Distributions</h3>
            <button
              onClick={() => navigate('/super-admin/distributions')}
              className="text-xs font-semibold text-olive underline"
            >
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-subtle border-b border-khakiborder font-bold uppercase text-muted">
                <tr>
                  <th className="py-2.5 px-4">Equipment</th>
                  <th className="py-2.5 px-4">Admin</th>
                  <th className="py-2.5 px-4">Done / Qty</th>
                  <th className="py-2.5 px-4">Pending</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder">
                {data.recent_distributions.map((d: any) => (
                  <tr key={d.id} className="hover:bg-subtle/40">
                    <td className="py-2.5 px-4">
                      <button
                        onClick={() => navigate(`/super-admin/distributions/${d.id}`)}
                        className="font-bold text-olive underline text-left"
                      >
                        {d.equipment_name}
                      </button>
                      <p className="text-[11px] text-muted">{d.classification}</p>
                    </td>
                    <td className="py-2.5 px-4 text-ink">{d.admin_name}</td>
                    <td className="py-2.5 px-4 tabular-nums font-semibold">
                      {d.submitted} / {d.total_quantity}
                    </td>
                    <td className="py-2.5 px-4">
                      <button
                        onClick={() =>
                          navigate(`/super-admin/distributions/${d.id}?status=OUTSTANDING`)
                        }
                        onMouseEnter={(e) => showPendingTooltip(e, d)}
                        onMouseLeave={() => setHoveredPending(null)}
                        className="font-bold text-crimson underline -ml-1.5 px-1.5 py-0.5 rounded hover:bg-crimson/10 transition-colors tabular-nums"
                      >
                        {d.pending}
                      </button>
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        onMouseEnter={(e) => showPendingTooltip(e, d)}
                        onMouseLeave={() => setHoveredPending(null)}
                        className={d.pending > 0 ? 'inline-block cursor-pointer' : 'inline-block'}
                      >
                        <StatusBadge status={d.status} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card-surface overflow-hidden">
          <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Recent Submissions</h3>
            <button
              onClick={() => navigate('/super-admin/equipment')}
              className="text-xs font-semibold text-olive underline"
            >
              View All
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-subtle border-b border-khakiborder font-bold uppercase text-muted">
                <tr>
                  <th className="py-2.5 px-4">Equipment Unit</th>
                  <th className="py-2.5 px-4">Submitted By</th>
                  <th className="py-2.5 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder">
                {data.recent_submissions.map((s: any) => (
                  <tr key={s.id} className="hover:bg-subtle/40">
                    <td className="py-2.5 px-4">
                      <p className="font-bold text-ink">{s.equipment_name}</p>
                      <p className="tabular-nums text-muted">{s.equipment_identifier}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-ink">{s.user_name}</p>
                      <p className="text-muted">{s.admin_name}</p>
                    </td>
                    <td className="py-2.5 px-4 text-muted whitespace-nowrap">
                      {formatDateTime(s.submitted_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {hoveredPending && (
        <div
          style={{
            left: hoveredPending.left,
            ...(hoveredPending.top !== undefined ? { top: hoveredPending.top } : {}),
            ...(hoveredPending.bottom !== undefined ? { bottom: hoveredPending.bottom } : {}),
          }}
          className="fixed z-50 w-72 max-h-72 overflow-y-auto rounded-xl bg-surface border border-khakiborder shadow-elevated p-3.5 pointer-events-none"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-crimson mb-2">
            Pending Forms — {hoveredPending.equipmentName}
          </p>
          <ul className="space-y-1.5">
            {hoveredPending.users.map((u, i) => (
              <li
                key={i}
                className="flex items-center justify-between gap-2 text-xs border-b border-khakiborder/40 last:border-0 pb-1 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink truncate">{u.full_name}</p>
                  {u.unit_designation && (
                    <p className="text-[10px] text-muted truncate">{u.unit_designation}</p>
                  )}
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full bg-crimson/10 text-crimson font-bold text-[11px] tabular-nums">
                  {u.pending_count} pending
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
