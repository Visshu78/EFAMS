import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  accent?: 'olive' | 'crimson' | 'gold';
  onClick?: () => void;
}> = ({ label, value, subtext, icon, accent = 'olive', onClick }) => {
  const borderAccent =
    accent === 'crimson'
      ? 'border-l-4 border-l-crimson'
      : accent === 'gold'
        ? 'border-l-4 border-l-gold'
        : 'border-l-4 border-l-olive';

  const iconTone =
    accent === 'crimson'
      ? 'bg-crimson/10 border-crimson/25 text-crimson'
      : accent === 'gold'
        ? 'bg-gold/15 border-gold/40 text-ink'
        : 'bg-sage-bg border-olive/20 text-olive';

  return (
    <div
      onClick={onClick}
      className={`card-surface p-5 ${borderAccent} ${onClick
        ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-elevated hover:border-olive/40 transition-all duration-200'
        : ''
        }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</p>
          <p className="text-3xl font-bold text-ink mt-1.5 tabular-nums tracking-tight">{value}</p>
          {subtext && <p className="text-xs text-muted mt-1.5">{subtext}</p>}
        </div>
        {icon && (
          <div className={`p-2.5 rounded-lg border shrink-0 ${iconTone}`}>
            {icon}
          </div>
        )}
      </div>
    </div>
  );
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const raw = (status || '').toUpperCase();
  const normalized = raw === 'IN_PROGRESS' ? 'PENDING' : raw;
  if (['SUBMITTED', 'COMPLETED', 'ACTIVE', 'APPROVED'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
        {normalized.replace('_', ' ')}
      </span>
    );
  }
  if (['ASSIGNED', 'PENDING_APPROVAL'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gold/15 text-ink border border-gold/50">
        <span className="w-1.5 h-1.5 rounded-full bg-gold" />
        {normalized.replace('_', ' ')}
      </span>
    );
  }
  if (['PENDING', 'CANCELLED', 'INACTIVE', 'UNASSIGNED'].includes(normalized)) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-crimson/10 text-crimson border border-crimson/30">
        <span className="w-1.5 h-1.5 rounded-full bg-crimson" />
        {normalized.replace('_', ' ')}
      </span>
    );
  }
  // PENDING / DRAFT
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-chrome text-muted border border-khakiborder">
      <span className="w-1.5 h-1.5 rounded-full bg-muted/60" />
      {normalized.replace('_', ' ')}
    </span>
  );
};

export const PageHeader: React.FC<{
  title: string;
  description?: string;
  breadcrumb?: string;
  actions?: React.ReactNode;
}> = ({ title, description, breadcrumb, actions }) => (
  <div className="mb-6 pb-4 border-b border-khakiborder flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
    <div>
      {breadcrumb && (
        <p className="text-[11px] font-semibold uppercase tracking-widest text-muted mb-1">
          {breadcrumb}
        </p>
      )}
      <h1 className="text-xl sm:text-2xl font-bold text-ink tracking-tight">{title}</h1>
      {description && <p className="text-sm text-muted mt-1">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
  </div>
);

export const ProgressBar: React.FC<{ percentage: number; showLabel?: boolean }> = ({
  percentage,
  showLabel = true,
}) => {
  const clamped = Math.max(0, Math.min(100, percentage));
  return (
    <div className="flex items-center gap-2.5">
      <div className="w-full h-2.5 rounded-full bg-chrome border border-khakiborder/60 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-olive to-[#556449] transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className="text-xs font-bold text-ink tabular-nums w-11 text-right">
          {clamped.toFixed(0)}%
        </span>
      )}
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', children }) => {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-ink/55 backdrop-blur-sm">
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col bg-surface border border-khakiborder rounded-xl shadow-elevated overflow-hidden`}
      >
        <div className="ceremonial-divider shrink-0" />
        <div className="px-5 py-3.5 bg-chrome border-b border-khakiborder flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-ink">{title}</h3>
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-subtle text-muted hover:text-ink transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
};

export const ConfirmActionModal: React.FC<{
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  confirmVariant?: 'primary' | 'danger';
  inputLabel?: string;
  inputPlaceholder?: string;
  inputRequired?: boolean;
  loading?: boolean;
  onClose: () => void;
  onConfirm: (inputValue: string) => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  inputLabel,
  inputPlaceholder,
  inputRequired = false,
  loading = false,
  onClose,
  onConfirm,
}) => {
  const [val, setVal] = React.useState('');
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setVal('');
      setErr(null);
    }
  }, [open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputRequired && !val.trim()) {
      setErr('Please enter a reason to continue.');
      return;
    }
    setErr(null);
    onConfirm(val.trim());
  };

  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {description && <p className="text-sm text-ink leading-relaxed">{description}</p>}
        {inputLabel && (
          <div>
            <label className="label-text">
              {inputLabel} {inputRequired && <span className="text-crimson">*</span>}
            </label>
            <textarea
              rows={3}
              value={val}
              onChange={(e) => {
                setVal(e.target.value);
                if (err) setErr(null);
              }}
              placeholder={inputPlaceholder}
              className="input-field text-sm"
              autoFocus
            />
            {err && <p className="text-xs font-semibold text-crimson mt-1">{err}</p>}
          </div>
        )}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} disabled={loading} className="btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className={confirmVariant === 'danger' ? 'btn-danger' : 'btn-primary'}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="py-12 px-6 text-center bg-subtle/50 rounded-md border border-dashed border-khakiborder">
    <p className="text-sm font-semibold text-ink">{title}</p>
    <p className="text-xs text-muted mt-1 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
