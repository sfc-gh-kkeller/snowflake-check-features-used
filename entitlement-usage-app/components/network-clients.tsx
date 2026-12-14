'use client';

import { EmptyState, ErrorState, LoadingRows, Pager, SearchBox } from '@/components/bits';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';

type IpsResponse = { rows: Row[]; total: number; page: number; pageSize: number; policy: string | null };
type ProfileResponse = { ip: string; rows: Row[] };

const label = (s: unknown) => (s ? String(s).toLowerCase().replace(/_/g, ' ') : '—');

export function NetworkClients({ windowDays }: { windowDays: number }) {
  const url = useUrlState();
  const q = url.get('nq');
  const page = num(url.get('page', '0'));
  const ip = url.get('ip');

  const { data, error, isPending } = useQuery({
    queryKey: ['network-ips', windowDays, q, page],
    queryFn: () => getJson<IpsResponse>(`/api/network/ips?window=${windowDays}&q=${encodeURIComponent(q)}&page=${page}`),
    placeholderData: (prev) => prev,
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          IPs with a login or ingress request in the last {windowDays} days.{' '}
          {data?.policy ? (
            <>
              Checked against the live allow-list <span className="font-mono">{data.policy}</span>.
            </>
          ) : (
            'No account network policy is active.'
          )}
        </p>
        <SearchBox value={q} onChange={(v) => url.set({ nq: v, page: null })} placeholder="Search IP address" label="Search IP addresses" />
      </div>
      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !data.rows.length && <EmptyState>No IPs active in this window.</EmptyState>}
      {data && data.rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>IP address</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead numeric>Logins {windowDays}d</TableHead>
              <TableHead numeric className="hidden md:table-cell">Requests {windowDays}d</TableHead>
              <TableHead numeric className="hidden md:table-cell">Failures</TableHead>
              <TableHead className="hidden lg:table-cell">Auth methods</TableHead>
              <TableHead className="hidden lg:table-cell">Clients</TableHead>
              <TableHead>Allow-list</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((r) => {
              const failures = num(r.FAILURES_30D) + num(r.INGRESS_FAILURES_30D);
              return (
                <TableRow
                  key={String(r.CLIENT_IP)}
                  tabIndex={0}
                  className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => url.set({ ip: String(r.CLIENT_IP) })}
                  onKeyDown={(e) => e.key === 'Enter' && url.set({ ip: String(r.CLIENT_IP) })}
                >
                  <TableCell className="font-mono text-[13px]">
                    {String(r.CLIENT_IP)}
                    {r.INTERNAL ? <div className="font-sans text-xs text-muted-foreground">internal range</div> : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {r.LAST_SEEN ? formatRelative(r.LAST_SEEN) : '—'}
                    <div className="text-xs text-muted-foreground">{formatDate(r.LAST_SEEN)}</div>
                  </TableCell>
                  <TableCell numeric>{formatNumber(r.LOGINS_30D)}</TableCell>
                  <TableCell numeric className="hidden md:table-cell">{formatNumber(r.REQUESTS_30D)}</TableCell>
                  <TableCell numeric className={cnFail(failures)}>{formatNumber(failures)}</TableCell>
                  <TableCell className="hidden max-w-[14rem] truncate text-sm lg:table-cell" title={String(r.AUTH_FACTORS_30D ?? '')}>
                    {label(r.AUTH_FACTORS_30D)}
                  </TableCell>
                  <TableCell className="hidden max-w-[12rem] truncate text-sm lg:table-cell" title={String(r.CLIENT_TYPES_30D ?? '')}>
                    {label(r.CLIENT_TYPES_30D)}
                  </TableCell>
                  <TableCell>
                    {r.IN_POLICY === null ? (
                      <span className="text-muted-foreground">no policy</span>
                    ) : r.IN_POLICY ? (
                      <Badge variant="success" className="rounded-[3px]">listed</Badge>
                    ) : (
                      <Badge variant="warning" className="rounded-[3px]">not listed</Badge>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => url.set({ page: p })} />}
      <IpSheet ip={ip} onClose={() => url.set({ ip: null })} />
    </div>
  );
}

const cnFail = (n: number) => (n > 0 ? 'text-redline' : '');

/** Users behind one IP, with the auth methods and clients they used. */
function IpSheet({ ip, onClose }: { ip: string; onClose: () => void }) {
  const { data, error, isPending } = useQuery({
    enabled: !!ip,
    queryKey: ['network-ip', ip],
    queryFn: () => getJson<ProfileResponse>(`/api/network/ip?ip=${encodeURIComponent(ip)}`),
  });
  return (
    <Sheet open={!!ip} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-2xl">
        <SheetHeader className="border-b border-border px-6 pb-5 pt-6">
          <SheetTitle className="font-mono text-lg">{ip}</SheetTitle>
          <SheetDescription>Users who connected from this address and how they authenticated.</SheetDescription>
        </SheetHeader>
        <div className="space-y-4 px-6 py-6">
          {error && <ErrorState error={error} />}
          {isPending && <LoadingRows rows={4} />}
          {data && !data.rows.length && <EmptyState>No logins from this address in the lookback.</EmptyState>}
          {data?.rows.map((r) => (
            <div key={String(r.USER_NAME)} className="border-t border-foreground/70 pt-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-mono text-[13px]">{String(r.USER_NAME ?? '(no user name)')}</span>
                <span className="text-xs text-muted-foreground">
                  last {formatDate(r.LAST_SEEN)} · first {formatDate(r.FIRST_SEEN)}
                </span>
              </div>
              <p className="mt-1 text-sm">
                <span className="tabular">{formatNumber(r.LOGINS_LOOKBACK)}</span> logins ·{' '}
                <span className={num(r.FAILURES_LOOKBACK) ? 'text-redline' : ''}>
                  <span className="tabular">{formatNumber(r.FAILURES_LOOKBACK)}</span> failed
                </span>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                auth: {label(r.AUTH_FACTORS)} · clients: {label(r.CLIENT_TYPES)}
              </p>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
