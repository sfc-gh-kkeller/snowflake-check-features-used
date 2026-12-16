'use client';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';

/** Used / unused / unverifiable as one strip. Widths are shares of the total. */
export function ShareStrip({
  used,
  unused,
  unverifiable = 0,
  className,
  delay = 0,
  label,
}: {
  used: number;
  unused: number;
  unverifiable?: number;
  className?: string;
  delay?: number;
  label?: string;
}) {
  const total = used + unused + unverifiable;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : '0%');
  return (
    <div
      role="img"
      aria-label={label ?? `${used} used, ${unused} unused, ${unverifiable} unverifiable`}
      className={cn('flex h-2.5 w-full overflow-hidden rounded-[2px] bg-muted', className)}
    >
      <div className="animate-grow-x bg-sage" style={{ width: pct(used), animationDelay: `${delay}ms` }} />
      <div className="animate-grow-x bg-redline" style={{ width: pct(unused), animationDelay: `${delay + 80}ms` }} />
      <div
        className="animate-grow-x"
        style={{
          width: pct(unverifiable),
          animationDelay: `${delay + 160}ms`,
          backgroundImage:
            'repeating-linear-gradient(135deg, var(--unverified) 0 2px, transparent 2px 5px)',
        }}
      />
    </div>
  );
}

const CONFIDENCE_STYLE: Record<string, string> = {
  HIGH: 'text-foreground border-foreground/30',
  MEDIUM: 'text-foreground/80 border-foreground/20',
  LOW: 'text-muted-foreground border-border',
  NONE: 'text-muted-foreground border-dashed border-border',
  INFERRED: 'text-redline border-redline/40 border-dashed',
  CANDIDATE: 'text-redline/80 border-redline/25 border-dotted',
  PENDING: 'text-warning border-warning/40 border-dashed',
};
const LABEL: Record<string, string> = {
  NONE: 'no signal',
  INFERRED: 'inferred',
  CANDIDATE: 'candidate',
  PENDING: 'pending',
};
const CONFIDENCE_HELP: Record<string, string> = {
  HIGH: 'Usage is recorded per object in ACCESS_HISTORY / QUERY_HISTORY.',
  MEDIUM: 'Usage is inferred from query types or related object reads.',
  LOW: 'Any activity on the object counts; the specific privilege is not distinguishable.',
  NONE: 'Snowflake records no per-user signal for this privilege. Review manually.',
  INFERRED:
    'No per-user signal. Inferred unused: no session activated a role that grants it in this window (including inherited use), and the user had no secondary-role sessions.',
  CANDIDATE:
    'Heuristic only. The granting role was not an active primary role in this window, but roles above it may have used it. Verify before revoking.',
  PENDING:
    'No recorded use yet, but the user was active after the newest object-access record (ACCOUNT_USAGE lags up to 3 hours). Not counted as unused.',
};

export function Confidence({ value }: { value: string | null | undefined }) {
  const v = (value ?? 'NONE').toUpperCase();
  return (
    <span
      title={CONFIDENCE_HELP[v]}
      className={cn(
        'inline-flex items-center rounded-[3px] border px-1.5 py-px font-mono text-[10.5px] tracking-wide',
        CONFIDENCE_STYLE[v] ?? CONFIDENCE_STYLE.NONE,
      )}
    >
      {LABEL[v] ?? v.toLowerCase()}
    </span>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  if (total <= pageSize) return null;
  const last = Math.max(0, Math.ceil(total / pageSize) - 1);
  return (
    <div className="flex items-center justify-between gap-3 px-1 pt-3 text-sm text-muted-foreground">
      <span className="tabular">
        {formatNumber(page * pageSize + 1)}–{formatNumber(Math.min(total, (page + 1) * pageSize))} of{' '}
        {formatNumber(total)}
      </span>
      <div className="flex gap-1">
        <Button variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" disabled={page >= last} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

export function ErrorState({ error }: { error: unknown }) {
  return (
    <div role="alert" className="flex items-start gap-3 border-l-2 border-redline bg-redline/5 px-4 py-3 text-sm">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-redline" />
      <span>{error instanceof Error ? error.message : 'Something went wrong.'}</span>
    </div>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return <div className="py-10 text-center font-display text-lg italic text-muted-foreground">{children}</div>;
}

export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2 py-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <label className="block w-full sm:w-72">
      <span className="sr-only">{label}</span>
      <input
        type="search"
        defaultValue={value}
        placeholder={placeholder}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onChange((e.target as HTMLInputElement).value.trim());
        }}
        onBlur={(e) => {
          if (e.target.value.trim() !== value) onChange(e.target.value.trim());
        }}
        className="h-9 w-full rounded-[3px] border border-input bg-card px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}

/** Select-all checkbox state for a page of selectable rows. */
export function Check({
  checked,
  indeterminate,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={disabled}
      checked={checked}
      ref={(el) => {
        if (el) el.indeterminate = !!indeterminate && !checked;
      }}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className="h-4 w-4 cursor-pointer accent-[var(--redline)] disabled:cursor-not-allowed disabled:opacity-30"
    />
  );
}
