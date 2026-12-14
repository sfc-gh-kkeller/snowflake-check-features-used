'use client';

import { Confidence, EmptyState, ErrorState, LoadingRows, SearchBox, ShareStrip } from '@/components/bits';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { UserTypeBadge } from '@/components/users-panel';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Fragment } from 'react';

const PAGE = 40;

/** Feature → how many users hold it vs. how many used it. Expand a row to see the holders. */
export function FeaturesPanel({ windowDays, managed }: { windowDays: number; managed: boolean }) {
  const url = useUrlState();
  const q = url.get('fq');
  const open = url.get('feature');
  const shown = num(url.get('fshow', String(PAGE)));

  const { data, error, isPending } = useQuery({
    queryKey: ['features', windowDays, managed, q],
    queryFn: () =>
      getJson<{ rows: Row[] }>(`/api/features?window=${windowDays}&managed=${managed ? 1 : 0}&q=${encodeURIComponent(q)}`),
    placeholderData: (prev) => prev,
  });
  const rows = data?.rows ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Each Snowflake feature or kind of data access, ranked by how many holders never used it in the last {windowDays}{' '}
          days. Expand one to see who holds it.
        </p>
        <SearchBox value={q} onChange={(v) => url.set({ fq: v, feature: null })} placeholder="Filter features (e.g. cortex, task)" label="Filter features" />
      </div>
      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !rows.length && <EmptyState>No features match.</EmptyState>}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Feature</TableHead>
              <TableHead numeric>Holders</TableHead>
              <TableHead numeric>Used by</TableHead>
              <TableHead className="hidden w-44 sm:table-cell">Holders who used it</TableHead>
              <TableHead className="hidden md:table-cell">Last used</TableHead>
              <TableHead className="hidden lg:table-cell">Signal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, shown).map((r) => {
              const name = String(r.FEATURE_NAME);
              const holders = num(r.HOLDERS);
              const used = num(r.USERS_USED);
              const isOpen = open === name;
              const Icon = isOpen ? ChevronDown : ChevronRight;
              return (
                <Fragment key={`${name}|${r.CATEGORY}`}>
                  <TableRow
                    tabIndex={0}
                    aria-expanded={isOpen}
                    className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => url.set({ feature: isOpen ? null : name })}
                    onKeyDown={(e) => e.key === 'Enter' && url.set({ feature: isOpen ? null : name })}
                  >
                    <TableCell className="max-w-[18rem]">
                      <div className="flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className={cn('truncate font-medium', used === 0 && 'redline')}>{name}</span>
                      </div>
                      <div className="pl-5 text-xs text-muted-foreground">{String(r.CATEGORY).toLowerCase()}</div>
                    </TableCell>
                    <TableCell numeric>{formatNumber(holders)}</TableCell>
                    <TableCell numeric className={used === 0 ? 'text-redline' : ''}>
                      {formatNumber(used)}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <ShareStrip used={used} unused={holders - used} className="h-2" />
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{formatDate(r.LAST_USED)}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <Confidence value={String(r.CONFIDENCE)} />
                    </TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={6} className="bg-muted/50 p-0">
                        <Holders feature={name} windowDays={windowDays} managed={managed} />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}
      {rows.length > shown && (
        <button
          className="w-full border-t border-border py-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => url.set({ fshow: shown + PAGE })}
        >
          Show {Math.min(PAGE, rows.length - shown)} more of {formatNumber(rows.length - shown)}
        </button>
      )}
    </div>
  );
}

function Holders({ feature, windowDays, managed }: { feature: string; windowDays: number; managed: boolean }) {
  const url = useUrlState();
  const { data, error, isPending } = useQuery({
    queryKey: ['feature-holders', feature, windowDays, managed],
    queryFn: () =>
      getJson<{ rows: Row[] }>(
        `/api/features?window=${windowDays}&managed=${managed ? 1 : 0}&feature=${encodeURIComponent(feature)}`,
      ),
  });
  if (error) return <div className="p-4"><ErrorState error={error} /></div>;
  if (isPending) return <div className="px-4"><LoadingRows rows={3} /></div>;
  const rows = data?.rows ?? [];
  if (!rows.length) return <EmptyState>No holders.</EmptyState>;
  return (
    <ul className="max-h-80 divide-y divide-border overflow-y-auto px-4 py-2">
      {rows.map((h) => {
        const unused = num(h.USES_WINDOW) === 0;
        return (
          <li key={String(h.USER_NAME)} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
            <button
              className={cn(
                'min-w-0 max-w-full truncate text-left font-mono text-[13px] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-[18rem]',
                unused && 'redline',
              )}
              onClick={() => url.set({ user: String(h.USER_NAME) })}
              title={String(h.USER_NAME)}
            >
              {String(h.USER_NAME)}
            </button>
            <UserTypeBadge type={h.USER_TYPE} disabled={h.DISABLED} />
            <span className="tabular text-muted-foreground">
              {formatNumber(h.USED_ENTITLEMENTS)} / {formatNumber(h.ENTITLEMENTS)} used ·{' '}
              <span className={unused ? 'text-redline' : ''}>{formatNumber(h.USES_WINDOW)} uses</span>
            </span>
            <span className="text-muted-foreground">last {h.LAST_USED ? formatDate(h.LAST_USED) : 'never'}</span>
            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={String(h.VIA_ROLES ?? '')}>
              via {String(h.VIA_ROLES ?? '')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
