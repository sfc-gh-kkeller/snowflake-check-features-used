'use client';

import { EmptyState, ErrorState, LoadingRows, SearchBox } from '@/components/bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { copyText } from '@/lib/clipboard';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';

type Entry = {
  entry: string;
  status: 'active' | 'unused' | 'never_seen';
  matchedIps: number;
  lastSeen: string | null;
  daysSinceSeen: number | null;
  requests30d: number;
  saasRules: string[];
  internal: boolean;
};
type PolicyResponse = {
  window: number;
  policy: string | null;
  networkRules: string | null;
  entries: Entry[];
  counts: Record<string, number>;
  notAllowed: Row[];
};

const STATUS: Record<Entry['status'], { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' }> = {
  active: { label: 'active', variant: 'success' },
  unused: { label: 'unused', variant: 'warning' },
  never_seen: { label: 'never seen', variant: 'destructive' },
};

export function NetworkPolicy({ windowDays }: { windowDays: number }) {
  const url = useUrlState();
  const q = url.get('pq');
  const filter = url.get('pf', 'attention') as 'attention' | 'all';
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState(false);
  const [copied, setCopied] = useState(false);

  const { data, error, isPending } = useQuery({
    queryKey: ['network-policy', windowDays],
    queryFn: () => getJson<PolicyResponse>(`/api/network/policy?days=${windowDays}`),
  });

  const rows = useMemo(() => {
    const all = data?.entries ?? [];
    return all
      .filter((e) => (filter === 'attention' ? e.status !== 'active' : true))
      .filter((e) => !q || e.entry.includes(q))
      .sort((a, b) => Number(a.status === 'active') - Number(b.status === 'active') || b.requests30d - a.requests30d);
  }, [data, filter, q]);

  const toggle = (entry: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(entry);
      else next.delete(entry);
      return next;
    });

  const generate = useMutation({
    mutationFn: () =>
      getJson<{ script: string; removed: number; kept: number }>('/api/network/script', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ days: windowDays, remove: [...selected] }),
      }),
  });

  const download = (script: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([script], { type: 'text/sql' }));
    a.download = `allow-list-review-${new Date().toISOString().slice(0, 10)}.sql`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (error) return <ErrorState error={error} />;
  if (isPending) return <LoadingRows />;
  if (!data) return null;
  if (!data.policy) {
    return <EmptyState>No account network policy is active, so there is no allow-list to review.</EmptyState>;
  }

  const c = data.counts;
  return (
    <div className="space-y-8">
      <section className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Entries on the allow-list" value={c.total} note={`policy ${data.policy}`} />
        <Stat label={`Active in the last ${windowDays}d`} value={c.active} note="seen recently" />
        <Stat label={`Unused for ${windowDays}+ days`} value={c.unused} note="seen, but not recently" tone="warn" />
        <Stat label="Never seen in lookback" value={c.neverSeen} note="no login or request" tone="alarm" />
      </section>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Removing an entry can lock out a service. A candidate policy with the kept entries is drafted, and Snowflake&apos;s
        EVALUATE_CANDIDATE_NETWORK_POLICY simulates it before anything is activated. {c.withSaasCover} entries are covered
        by Snowflake SaaS rules, which update automatically and are better to use than static addresses.
        {data.networkRules ? ' Network-rule entries are not analysed here.' : ''}
      </p>

      <section aria-labelledby="entries-h" className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 id="entries-h" className="font-display text-xl font-medium">
            Allow-list entries
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox value={q} onChange={(v) => url.set({ pq: v })} placeholder="Filter address" label="Filter entries" />
            <div role="radiogroup" aria-label="Show" className="inline-flex gap-1">
              {(['attention', 'all'] as const).map((f) => (
                <button
                  key={f}
                  role="radio"
                  aria-checked={filter === f}
                  onClick={() => url.set({ pf: f === 'attention' ? null : f })}
                  className={cn(
                    'rounded-[3px] border px-2.5 py-1 text-xs',
                    filter === f ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-accent',
                  )}
                >
                  {f === 'attention' ? 'needs review' : 'all'}
                </button>
              ))}
            </div>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8" />
              <TableHead>Entry</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last seen</TableHead>
              <TableHead numeric className="hidden sm:table-cell">Requests {windowDays}d</TableHead>
              <TableHead className="hidden md:table-cell">SaaS cover</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e) => (
              <TableRow key={e.entry}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={`Select ${e.entry} for removal`}
                    className="h-4 w-4 cursor-pointer accent-[var(--redline)]"
                    checked={selected.has(e.entry)}
                    onChange={(ev) => toggle(e.entry, ev.target.checked)}
                  />
                </TableCell>
                <TableCell className={cn('font-mono text-[13px]', e.internal && 'underline decoration-dotted')} title={e.internal ? 'Private or placeholder range' : undefined}>
                  {e.entry}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS[e.status].variant} className="rounded-[3px]">
                    {STATUS[e.status].label}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm">
                  {e.lastSeen ? formatDate(e.lastSeen) : <span className="text-muted-foreground">none in lookback</span>}
                </TableCell>
                <TableCell numeric className="hidden sm:table-cell">{formatNumber(e.requests30d)}</TableCell>
                <TableCell className="hidden font-mono text-[12px] md:table-cell">
                  {e.saasRules.length ? e.saasRules[0] : <span className="text-muted-foreground">—</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!rows.length && <EmptyState>Nothing needs review in this window.</EmptyState>}
      </section>

      {selected.size > 0 && (
        <div className="sticky bottom-4 flex flex-wrap items-center justify-between gap-3 border border-foreground/80 bg-card px-4 py-3 shadow-sm">
          <p className="text-sm">
            <span className="tabular">{selected.size}</span> entr{selected.size === 1 ? 'y' : 'ies'} selected for removal
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setDialog(true);
                setCopied(false);
                generate.mutate();
              }}
            >
              <FileText className="h-4 w-4" /> Draft review script
            </Button>
          </div>
        </div>
      )}

      <section aria-labelledby="nea-h" className="space-y-3">
        <h2 id="nea-h" className="font-display text-xl font-medium">
          Seen in the last {windowDays} days but not on the allow-list
        </h2>
        <p className="text-sm text-muted-foreground">
          These addresses connected or sent requests, and no allow-list entry covers them. Some may be blocked; others may
          reach the service through private connectivity. Check the success counts before acting on them.
        </p>
        {!data.notAllowed.length ? (
          <EmptyState>Every recent address is covered by the allow-list.</EmptyState>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>IP</TableHead>
                <TableHead>Last seen</TableHead>
                <TableHead numeric>Logins</TableHead>
                <TableHead numeric>Requests</TableHead>
                <TableHead numeric className="hidden sm:table-cell">Failed requests</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.notAllowed.slice(0, 50).map((r) => (
                <TableRow key={String(r.CLIENT_IP)}>
                  <TableCell className="font-mono text-[13px]">{String(r.CLIENT_IP)}</TableCell>
                  <TableCell className="text-sm">{formatDate(r.LAST_SEEN)}</TableCell>
                  <TableCell numeric>{formatNumber(r.LOGINS_LOOKBACK)}</TableCell>
                  <TableCell numeric>{formatNumber(r.REQUESTS_30D)}</TableCell>
                  <TableCell numeric className={cn('hidden sm:table-cell', num(r.INGRESS_FAILURES_30D) && 'text-redline')}>
                    {formatNumber(r.INGRESS_FAILURES_30D)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-4xl grid-rows-[auto_1fr_auto] overflow-hidden bg-card">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-medium">Allow-list review script</DialogTitle>
            <DialogDescription>
              Nothing has been run. The script creates a candidate policy and evaluates it. Activation is commented out.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-auto border-l-2 border-redline bg-background">
            {generate.isPending && <p className="p-4 font-mono text-sm text-muted-foreground">Drafting…</p>}
            {generate.error && <div className="p-4"><ErrorState error={generate.error} /></div>}
            {generate.data && (
              <pre className="whitespace-pre-wrap break-words p-4 font-mono text-[12.5px] leading-relaxed">{generate.data.script}</pre>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={!generate.data}
              onClick={async () => setCopied(generate.data ? await copyText(generate.data.script) : false)}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button disabled={!generate.data} onClick={() => generate.data && download(generate.data.script)}>
              <Download className="h-4 w-4" /> Download .sql
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: number; note: string; tone?: 'warn' | 'alarm' }) {
  return (
    <div className="border-t border-foreground/70 pt-2">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('font-display text-4xl tabular', tone === 'alarm' && 'text-redline', tone === 'warn' && 'text-foreground')}>
        {formatNumber(value)}
      </p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}
