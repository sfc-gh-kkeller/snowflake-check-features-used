'use client';

import { EmptyState, ErrorState, LoadingRows, Pager, SearchBox, ShareStrip } from '@/components/bits';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';

type UsersResponse = { rows: Row[]; total: number; page: number; pageSize: number };

const SORTS = [
  ['unused', 'Most unused'],
  ['share', 'Highest unused share'],
  ['stale', 'Most stale roles'],
  ['login', 'Oldest login'],
  ['name', 'Name'],
] as const;

export function UserTypeBadge({ type, disabled }: { type: unknown; disabled?: unknown }) {
  return (
    <span className="inline-flex gap-1">
      {!!type && type !== 'PERSON' && (
        <Badge variant="outline" className="rounded-[3px] px-1.5 py-0 font-mono text-[10px] font-normal">
          {String(type).toLowerCase().replace(/_/g, ' ')}
        </Badge>
      )}
      {(disabled === true || disabled === 'true') && (
        <Badge className="rounded-[3px] border-transparent bg-redline/15 px-1.5 py-0 text-[10px] font-medium text-redline">
          disabled
        </Badge>
      )}
    </span>
  );
}

export function UsersPanel({ windowDays, managed }: { windowDays: number; managed: boolean }) {
  const url = useUrlState();
  const q = url.get('uq');
  const sort = url.get('sort', 'unused');
  const page = num(url.get('upage', '0'));

  const { data, error, isPending } = useQuery({
    queryKey: ['users', windowDays, managed, q, sort, page],
    queryFn: () =>
      getJson<UsersResponse>(
        `/api/users?window=${windowDays}&managed=${managed ? 1 : 0}&q=${encodeURIComponent(q)}&sort=${sort}&page=${page}`,
      ),
    placeholderData: (prev) => prev,
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SearchBox value={q} onChange={(v) => url.set({ uq: v, upage: null })} placeholder="Search user, login or email" label="Search users" />
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Sort
          <select
            value={sort}
            onChange={(e) => url.set({ sort: e.target.value, upage: null })}
            className="h-9 rounded-[3px] border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !data.rows.length && <EmptyState>No users match.</EmptyState>}
      {data && data.rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead numeric>Roles</TableHead>
              <TableHead numeric className="hidden md:table-cell">Data unused</TableHead>
              <TableHead numeric className="hidden md:table-cell">Features unused</TableHead>
              <TableHead className="w-40">Unused share</TableHead>
              <TableHead className="hidden lg:table-cell">Last login</TableHead>
              <TableHead className="hidden lg:table-cell">Last used anything</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((r) => {
              const measured = num(r.MEASURED);
              const unused = num(r.UNUSED);
              const stale = num(r.STALE_ROLES);
              return (
                <TableRow
                  key={String(r.USER_NAME)}
                  tabIndex={0}
                  className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => url.set({ user: String(r.USER_NAME), epage: null })}
                  onKeyDown={(e) => e.key === 'Enter' && url.set({ user: String(r.USER_NAME), epage: null })}
                >
                  <TableCell className="max-w-[16rem]">
                    <div className="truncate font-mono text-[13px]" title={String(r.USER_NAME)}>
                      {String(r.USER_NAME)}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <UserTypeBadge type={r.USER_TYPE} disabled={r.DISABLED} />
                      {r.ROLE_LIST && (
                        <span className="truncate text-xs text-muted-foreground" title={String(r.ROLE_LIST)}>
                          {String(r.ROLE_LIST)}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell numeric>
                    {formatNumber(r.ROLES)}
                    {stale > 0 && <span className="ml-1 text-redline">({stale} stale)</span>}
                  </TableCell>
                  <TableCell numeric className="hidden md:table-cell">
                    <span className={num(r.DATA_UNUSED) ? 'text-redline' : ''}>{formatNumber(r.DATA_UNUSED)}</span>
                    <span className="text-muted-foreground"> / {formatNumber(r.DATA_TOTAL)}</span>
                  </TableCell>
                  <TableCell numeric className="hidden md:table-cell">
                    <span className={num(r.FEATURE_UNUSED) ? 'text-redline' : ''}>{formatNumber(r.FEATURE_UNUSED)}</span>
                    <span className="text-muted-foreground"> / {formatNumber(r.FEATURE_TOTAL)}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <ShareStrip used={measured - unused} unused={unused} className="h-2 w-24" />
                      <span className="w-10 text-right text-xs tabular text-muted-foreground">
                        {measured ? `${Math.round((unused / measured) * 100)}%` : '—'}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell" title={formatDate(r.LAST_SUCCESS_LOGIN)}>
                    {r.LAST_SUCCESS_LOGIN ? formatRelative(r.LAST_SUCCESS_LOGIN) : 'never'}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                    {r.LAST_USED ? formatDate(r.LAST_USED) : <span className="text-redline">no use recorded</span>}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => url.set({ upage: p })} />}
    </div>
  );
}
