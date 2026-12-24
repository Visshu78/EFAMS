import React, { useEffect, useState } from 'react';
import { Database, Search } from 'lucide-react';
import { apiRequest, ApiError } from '../../lib/api';
import { EmptyState, PageHeader } from '../../components/ui/SharedComponents';

interface TableSummary {
  name: string;
  row_count: number;
  columns: string[];
}

interface TablePreview {
  table: string;
  total_rows: number;
  columns: string[];
  rows: Record<string, any>[];
}

export const DatabaseViewerPage: React.FC = () => {
  const [tables, setTables] = useState<TableSummary[]>([]);
  const [selectedTable, setSelectedTable] = useState<string>('');
  const [preview, setPreview] = useState<TablePreview | null>(null);
  const [loadingTables, setLoadingTables] = useState(true);
  const [loadingRows, setLoadingRows] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoadingTables(true);
    apiRequest<{ items: TableSummary[] }>('/system/database/tables')
      .then((res) => {
        setTables(res.items);
        if (res.items.length > 0) {
          setSelectedTable(res.items[0].name);
        }
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load tables.'))
      .finally(() => setLoadingTables(false));
  }, []);

  useEffect(() => {
    if (!selectedTable) return;
    setLoadingRows(true);
    setError(null);
    apiRequest<TablePreview>(`/system/database/tables/${encodeURIComponent(selectedTable)}?limit=100`)
      .then(setPreview)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Failed to load table rows.'))
      .finally(() => setLoadingRows(false));
  }, [selectedTable]);

  const formatCell = (val: any): string => {
    if (val === null || val === undefined) return '—';
    if (typeof val === 'object') {
      const s = JSON.stringify(val);
      return s.length > 90 ? `${s.slice(0, 90)}…` : s;
    }
    const str = String(val);
    return str.length > 90 ? `${str.slice(0, 90)}…` : str;
  };

  const filteredRows = (preview?.rows || []).filter((row) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q));
  });

  return (
    <div>
      <PageHeader
        breadcrumb="Super Admin • Read-Only Inspector"
        title="Database Tables"
        description="Read-only inspection of live backend database tables and records (sensitive credential hashes are masked)."
      />

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-crimson/10 border border-crimson/40 text-sm text-crimson">
          {error}
        </div>
      )}

      {loadingTables ? (
        <div className="card-surface p-8 text-center text-sm text-muted">
          Loading database schema...
        </div>
      ) : (
        <div className="space-y-5">
          {/* Table Selector Pills */}
          <div className="card-surface p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-3">
              Tables ({tables.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {tables.map((t) => {
                const active = t.name === selectedTable;
                return (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => {
                      setSelectedTable(t.name);
                      setSearch('');
                    }}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                      active
                        ? 'bg-olive text-white border-olive shadow-sm'
                        : 'bg-subtle text-ink border-khakiborder hover:bg-chrome'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span className="font-mono">{t.name}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-surface text-muted'
                      }`}
                    >
                      {t.row_count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Table Data */}
          <div className="card-surface overflow-hidden">
            <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-ink font-mono">{selectedTable}</h3>
                <p className="text-xs text-muted">
                  Showing {filteredRows.length} of {preview?.total_rows ?? 0} row(s) •{' '}
                  {preview?.columns.length ?? 0} columns
                </p>
              </div>
              <div className="relative sm:w-72">
                <Search className="w-4 h-4 text-muted absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter rows..."
                  className="input-field pl-9 py-1.5 text-xs"
                />
              </div>
            </div>

            {loadingRows ? (
              <div className="p-8 text-center text-sm text-muted">Loading records...</div>
            ) : !preview || filteredRows.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No Rows Found"
                  description="This table has no records matching your filter."
                />
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[60vh]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-subtle border-b border-khakiborder sticky top-0 z-10">
                    <tr>
                      {preview.columns.map((col) => (
                        <th
                          key={col}
                          className="py-2.5 px-3 font-mono font-bold text-[11px] uppercase tracking-wider text-muted whitespace-nowrap"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-khakiborder">
                    {filteredRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-subtle/50">
                        {preview.columns.map((col) => (
                          <td
                            key={col}
                            className="py-2 px-3 font-mono text-ink whitespace-nowrap max-w-xs truncate"
                            title={
                              row[col] === null || row[col] === undefined
                                ? ''
                                : typeof row[col] === 'object'
                                ? JSON.stringify(row[col])
                                : String(row[col])
                            }
                          >
                            {formatCell(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
