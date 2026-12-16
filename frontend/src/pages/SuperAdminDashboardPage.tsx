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
  FilePlus2,
  FolderKanban,
  UserCog,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  KpiCard,
  PageHeader,
  StatusBadge,
  formatDateTime,
} from '../components/ui/SharedComponents';

const PIE_COLORS = ['#3F4A36', '#D4AF37', '#B91C1C'];

export const SuperAdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any | null>(null);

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

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Summary of formations, distributions, and equipment feedback submissions."
        actions={
          <>
            <button onClick={() => navigate('/super-admin/admins?create=USER')} className="btn-secondary">
              <UserPlus className="w-4 h-4" />
              New User
            </button>
            <button
              onClick={() => navigate('/super-admin/form-builder')}
              className="btn-primary"
            >
              <FilePlus2 className="w-4 h-4" />
              Edit Form
            </button>
          </>
        }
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
          label="Active Distributions"
          value={kpis.total_distributions}
          subtext={`${kpis.total_equipment_items} Total Equipment Units`}
          icon={<FolderKanban className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/distributions')}
        />
        <KpiCard
          label="Completed Feedback"
          value={kpis.total_submissions}
          subtext={`${kpis.completion_percentage}% Overall Completion`}
          icon={<CheckCircle2 className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/submissions?status=SUBMITTED')}
        />
        <KpiCard
          label="Pending Feedback"
          value={kpis.pending_submissions}
          subtext="Click to view pending units"
          accent="crimson"
          icon={<Clock className="w-5 h-5" />}
          onClick={() => navigate('/super-admin/submissions?status=OUTSTANDING')}
        />
      </div>

      {/* 2 Clear Visual Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <div className="lg:col-span-7 card-surface p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-ink">Progress by Formation Admin</h3>
              <p className="text-xs text-muted">Distributed units vs submitted feedback</p>
            </div>
            <button
              onClick={() => navigate('/super-admin/analytics')}
              className="text-xs font-semibold text-olive underline"
            >
              More Charts
            </button>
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
                  dataKey="equipment_quantity"
                  name="Distributed"
                  fill="#D4AF37"
                  stroke="#B8962E"
                  strokeWidth={1}
                  maxBarSize={56}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="submitted_count"
                  name="Submitted"
                  fill="#3F4A36"
                  maxBarSize={56}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 card-surface p-5">
          <h3 className="text-sm font-bold text-ink">Submission Status</h3>
          <p className="text-xs text-muted mb-4">Completed vs In-Progress vs Pending</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.submission_breakdown}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                >
                  {data.submission_breakdown.map((_: any, index: number) => (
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
                        className="font-bold text-crimson underline"
                      >
                        {d.pending}
                      </button>
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={d.status} />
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
              onClick={() => navigate('/super-admin/submissions')}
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
                      <p className="font-mono text-muted">{s.equipment_identifier}</p>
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
    </div>
  );
};
