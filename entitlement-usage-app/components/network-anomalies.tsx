'use client';

import { EmptyState, ErrorState, LoadingRows } from '@/components/bits';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getJson, type Row, useUrlState } from '@/lib/client';
import { formatDateTime, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';

type AnomaliesResponse = { events: Row[]; counts: Row[]; severity: string | null };

const RULE_TITLE: Record<string, string> = {
  FAILURE_BURST: 'Failed-login burst',
  NEW_IP_FOR_USER: 'New IP for a user',
  NEW_AUTH_FACTOR: 'New auth method for a user',
  NEW_CLIENT_TYPE: 'New client for a user',
  DORMANT_USER_RETURNED: 'Dormant user active again',
};
const SEVERITY_STYLE: Record<string, string> = {
  HIGH: 'bg-redline/15 text-redline',
  MEDIUM: 'bg-foreground/10 text-foreground',
  LOW: 'bg-muted text-muted-foreground',
};
const SEVERITIES = ['', 'HIGH', 'MEDIUM', 'LOW'] as const;

export function NetworkAnomalies() {
  const url = useUrlState();
  const severity = url.get('sev');
  const { data, error, isPending } = useQuery({
    queryKey: ['network-anomalies', severity],
    queryFn: () => getJson<AnomaliesResponse>(`/api/network/anomalies${severity ? `?severity=${severity}` : ''}`),
  });

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {(data?.counts ?? []).map((c) => (
          <div key={`${c.RULE_NAME}-${c.SEVERITY}`} className="border-t border-foreground/70 pt-2">
            <p className="text-xs text-muted-foreground">{RULE_TITLE[String(c.RULE_NAME)] ?? String(c.RULE_NAME)}</p>
            <p className="font-display text-3xl tabular">{formatNumber(c.EVENTS)}</p>
            <p className="text-xs text-muted-foreground">
              {String(c.SEVERITY).toLowerCase()} · {formatNumber(c.IPS)} IPs
            </p>
          </div>
        ))}
      </div>

      <div role="radiogroup" aria-label="Severity" className="inline-flex flex-wrap gap-1">
        {SEVERITIES.map((s) => (
          <button
            key={s || 'all'}
            role="radio"
            aria-checked={severity === s}
            onClick={() => url.set({ sev: s || null })}
            className={cn(
              'rounded-[3px] border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              severity === s ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-accent',
            )}
          >
            {s ? s.toLowerCase() : 'all'}
          </button>
        ))}
      </div>

      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !data.events.length && <EmptyState>No anomalies against each user&apos;s baseline.</EmptyState>}
      {data && data.events.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Severity</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead className="hidden sm:table-cell">User</TableHead>
              <TableHead>IP</TableHead>
              <TableHead>When (UTC)</TableHead>
              <TableHead className="hidden md:table-cell">Why it fired</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.events.map((e, i) => (
              <TableRow key={i}>
                <TableCell>
                  <span className={cn('rounded-[3px] px-1.5 py-0.5 font-mono text-[11px]', SEVERITY_STYLE[String(e.SEVERITY)])}>
                    {String(e.SEVERITY).toLowerCase()}
                  </span>
                </TableCell>
                <TableCell className="text-sm font-medium">{RULE_TITLE[String(e.RULE_NAME)] ?? String(e.RULE_NAME)}</TableCell>
                <TableCell className="hidden font-mono text-[12px] sm:table-cell">
                  {e.USER_NAME ? String(e.USER_NAME) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="font-mono text-[12px]">{String(e.CLIENT_IP)}</TableCell>
                <TableCell className="text-sm">{formatDateTime(e.EVENT_AT)}</TableCell>
                <TableCell className="hidden max-w-[24rem] text-sm text-muted-foreground md:table-cell">
                  {String(e.DETAIL)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="text-xs text-muted-foreground">
        Baselines use the lookback in CONFIG; the recent window is NETWORK_CONFIG.RECENT_DAYS. A new value is compared with
        the same user&apos;s earlier history, so users with no baseline are not flagged.
      </p>
    </div>
  );
}
