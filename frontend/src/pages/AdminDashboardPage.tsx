import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Clock, FolderKanban } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  KpiCard,
  PageHeader,
  StatusBadge,
} from '../components/ui/SharedComponents';

export const AdminDashboardPage: React.FC = () => {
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
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < 240;
    setHoveredPending({
      equipmentName: dist.equipment_name,
      users,
      left: Math.max(12, Math.min(rect.left - 40, window.innerWidth - 310)),
      top: openUpward ? undefined : rect.bottom + 8,
      bottom: openUpward ? window.innerHeight - rect.top + 8 : undefined,
    });
  };

  useEffect(() => {
    apiRequest('/dashboard/admin').then(setData);
  }, []);

  if (!data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-muted">
        Loading dashboard...
      </div>
    );
  }

  const { kpis } = data;
  const allDistributions: any[] = data.distribution_progress || [];
  const totalDistributions = allDistributions.length || Number(kpis.total_distributions || 0);
  const submittedDistributions = allDistributions.filter(
    (d) => d.status === 'COMPLETED' || (d.total_quantity > 0 && d.pending === 0)
  ).length;
  const pendingDistributions = Math.max(0, totalDistributions - submittedDistributions);
  const distCompletionPct =
    totalDistributions > 0 ? Math.round((submittedDistributions / totalDistributions) * 1000) / 10 : 0;

  return (
    <div>
      <PageHeader
        title="Distributions Overview"
        description="High-level status of your equipment distributions. Open any distribution to inspect unit-level forms."
      />

      {/* 3 Distribution-Level Hierarchy KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <KpiCard
          label="My Distributions"
          value={totalDistributions}
          subtext="Total equipment distributions"
          icon={<FolderKanban className="w-5 h-5" />}
          onClick={() => navigate('/admin/distributions')}
        />
        <KpiCard
          label="Submitted Distributions"
          value={submittedDistributions}
          subtext={`${distCompletionPct}% Distributions Completed`}
          icon={<CheckCircle2 className="w-5 h-5" />}
          onClick={() => navigate('/admin/distributions')}
        />
        <KpiCard
          label="Pending Distributions"
          value={pendingDistributions}
          subtext="Open a distribution below to view pending forms"
          accent="crimson"
          icon={<Clock className="w-5 h-5" />}
          onClick={() => navigate('/admin/distributions')}
        />
      </div>

      {/* Full-Width Distribution Progress Chart */}
      <div className="card-surface p-5 mb-6">
        <div className="mb-4">
          <h3 className="text-sm font-bold text-ink">Distribution Progress</h3>
          <p className="text-xs text-muted">Submitted vs pending units per distribution</p>
        </div>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={allDistributions}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D8D2C3" />
              <XAxis dataKey="equipment_name" tick={{ fontSize: 11, fill: '#52594E' }} />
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
              <Bar dataKey="submitted" name="Submitted" stackId="a" fill="#4A7C59" maxBarSize={52} />
              <Bar dataKey="pending" name="Pending" stackId="a" fill="#B84A39" radius={[4, 4, 0, 0]} maxBarSize={52} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Full-Width My Distributions Table */}
      <div className="card-surface overflow-hidden">
        <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">My Distributions</h3>
          <button
            onClick={() => navigate('/admin/distributions')}
            className="text-xs font-semibold text-olive underline"
          >
            View All
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-subtle border-b border-khakiborder text-xs font-bold uppercase text-muted">
              <tr>
                <th className="py-3 px-4">Equipment</th>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">Done / Qty</th>
                <th className="py-3 px-4">Pending</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-khakiborder">
              {(data.recent_distributions || []).map((d: any) => (
                <tr key={d.id} className="hover:bg-subtle/40">
                  <td className="py-3 px-4">
                    <button
                      onClick={() => navigate(`/admin/distributions/${d.id}`)}
                      className="font-bold text-olive hover:underline text-left"
                    >
                      {d.equipment_name}
                    </button>
                    <p className="text-xs text-muted">{d.classification}</p>
                  </td>
                  <td className="py-3 px-4 tabular-nums text-xs text-muted font-medium">
                    {d.reference_code}
                  </td>
                  <td className="py-3 px-4 font-semibold tabular-nums">
                    {d.submitted} / {d.total_quantity}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      onClick={() =>
                        navigate(`/admin/distributions/${d.id}?status=OUTSTANDING`)
                      }
                      onMouseEnter={(e) => showPendingTooltip(e, d)}
                      onMouseLeave={() => setHoveredPending(null)}
                      className="font-bold text-crimson underline -ml-1.5 px-1.5 py-0.5 rounded hover:bg-crimson/10 transition-colors tabular-nums"
                    >
                      {d.pending}
                    </button>
                  </td>
                  <td className="py-3 px-4">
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
