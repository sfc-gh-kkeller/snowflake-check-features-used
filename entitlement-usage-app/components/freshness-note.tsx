'use client';

import { getJson } from '@/lib/client';
import { formatDateTime, formatRelative } from '@/lib/format';
import { completeThrough, summarizeFreshness, type FreshnessRow } from '@/lib/freshness';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';

/**
 * One line saying how current each feed is, plus any gap-fill or coverage warnings.
 * `sources` limits it to the feeds a page actually uses, so a slow feed elsewhere
 * (ingress, for the entitlement page) does not hold back its "complete through" time.
 */
export function FreshnessNote({ sources }: { sources?: string[] }) {
  const { data } = useQuery({
    queryKey: ['freshness'],
    queryFn: () => getJson<{ rows: FreshnessRow[]; refreshedAt: string | null }>('/api/freshness'),
    refetchInterval: 5 * 60_000,
  });
  if (!data?.rows?.length) return null;
  const items = summarizeFreshness(data.rows).filter((i) => !sources || sources.includes(i.source));
  const warnings = items.flatMap((i) => i.warnings.map((w) => `${i.label}: ${w}`));
  const through = completeThrough(items);
  return (
    <div className="mt-1 space-y-1 text-xs text-muted-foreground">
      <p>
        {data.refreshedAt && <span title={formatDateTime(data.refreshedAt)}>Rebuilt {formatRelative(data.refreshedAt)}. </span>}
        {through && <span title={formatDateTime(through)}>Complete through {formatDateTime(through)}: </span>}
        {items.map((i, n) => (
          <span key={i.source}>
            {n > 0 && ' · '}
            {i.label} {i.through ? formatRelative(i.through) : 'n/a'}
            {i.live && <span className="text-sage"> (live)</span>}
          </span>
        ))}
      </p>
      {warnings.map((w) => (
        <p key={w} role="status" className="flex items-start gap-1.5 text-redline">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
        </p>
      ))}
    </div>
  );
}
