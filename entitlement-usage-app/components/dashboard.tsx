'use client';

import { ChangeOrder } from '@/components/change-order';
import { FreshnessNote } from '@/components/freshness-note';
import { FeaturesPanel } from '@/components/features-panel';
import { Hero, useSummary } from '@/components/hero';
import { StaleGrantsPanel, UnusedRolePrivilegesPanel } from '@/components/roles-panels';
import { SelectionProvider } from '@/components/selection';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { UserSheet } from '@/components/user-sheet';
import { UsersPanel } from '@/components/users-panel';
import { getJson, useUrlState } from '@/lib/client';
import { cn } from '@/lib/utils';
import { parseWindow, WINDOWS } from '@/lib/windows';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { rebuildOutcome, type RebuildOutcome, type RebuildStatus } from '@/lib/rebuild';
import { useEffect, useState } from 'react';
import Link from 'next/link';

const TABS = [
  ['users', 'Users'],
  ['grants', 'Stale role grants'],
  ['privileges', 'Unused role privileges'],
  ['features', 'Features'],
] as const;
type Tab = (typeof TABS)[number][0];

export function Dashboard() {
  const url = useUrlState();
  const windowDays = parseWindow(url.get('window'));
  const managed = url.get('managed') === '1';
  const tab = (TABS.find(([t]) => t === url.get('tab'))?.[0] ?? 'users') as Tab;

  return (
    <SelectionProvider>
      <div className="mx-auto max-w-7xl px-4 pb-32 pt-6 sm:px-8">
        <Masthead windowDays={windowDays} managed={managed} />
        <div className="mt-10 sm:mt-14">
          <Hero windowDays={windowDays} managed={managed} />
        </div>

        <nav aria-label="Views" className="mt-14 flex gap-1 overflow-x-auto border-b border-foreground/80">
          {TABS.map(([t, label]) => (
            <button
              key={t}
              onClick={() => url.set({ tab: t === 'users' ? null : t, rpage: null, rq: null })}
              aria-current={tab === t ? 'page' : undefined}
              className={cn(
                '-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tab === t ? 'border-redline font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="mt-5 min-w-0">
          {tab === 'users' && <UsersPanel windowDays={windowDays} managed={managed} />}
          {tab === 'grants' && <StaleGrantsPanel windowDays={windowDays} managed={managed} />}
          {tab === 'privileges' && <UnusedRolePrivilegesPanel windowDays={windowDays} />}
          {tab === 'features' && <FeaturesPanel windowDays={windowDays} managed={managed} />}
        </div>

        <Footnote />
      </div>
      <UserSheet windowDays={windowDays} />
      <ChangeOrder windowDays={windowDays} />
    </SelectionProvider>
  );
}

function Masthead({ windowDays, managed }: { windowDays: number; managed: boolean }) {
  const url = useUrlState();
  const summary = useSummary(windowDays, managed);
  const h = summary.data?.headline;
  const qc = useQueryClient();
  // Start the rebuild task, then poll its status until this run finishes, fails or is skipped.
  const [job, setJob] = useState<{ startedAt: string; previousRefreshedAt: string | null } | null>(null);
  const [outcome, setOutcome] = useState<RebuildOutcome | null>(null);
  const refresh = useMutation({
    mutationFn: () =>
      getJson<{ startedAt: string; previousRefreshedAt: string | null }>('/api/refresh', { method: 'POST' }),
    onSuccess: (d) => {
      setOutcome(null);
      setJob({ startedAt: d.startedAt, previousRefreshedAt: d.previousRefreshedAt });
    },
  });
  const status = useQuery({
    queryKey: ['rebuild-status', job?.startedAt],
    queryFn: () => getJson<RebuildStatus>('/api/refresh'),
    enabled: !!job,
    refetchInterval: 15_000,
  });
  useEffect(() => {
    if (!job || !status.data) return;
    const o = rebuildOutcome({ ...job, status: status.data });
    if (o.kind === 'running') return;
    setOutcome(o);
    setJob(null);
    if (o.kind === 'done') qc.invalidateQueries();
  }, [job, status.data, qc]);
  const busy = refresh.isPending || !!job;
  const label = refresh.isPending
    ? 'Starting…'
    : job
      ? 'Rebuilding…'
      : refresh.isError
        ? 'Could not start — retry'
        : outcome?.kind === 'done'
          ? 'Rebuilt just now'
          : outcome?.kind === 'skipped'
            ? 'Skipped: a rebuild was already running'
            : outcome?.kind === 'failed'
              ? 'Rebuild failed — retry'
              : outcome?.kind === 'timeout'
                ? 'Still running — check back later'
                : 'Rebuild now';

  return (
    <header className="flex flex-col gap-5 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <p className="font-mono text-xs text-muted-foreground">{h?.ACCOUNT ? String(h.ACCOUNT) : ' '}</p>
        <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Entitlement Usage</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Held versus used: privileges, features and data access per user.{' '}
          <Link href="/network" className="underline underline-offset-4 hover:text-foreground">
            Network and IP allow-list →
          </Link>{' '}
          {h?.LOOKBACK_DAYS && <span>{String(h.LOOKBACK_DAYS)}-day history.</span>}
        </p>
        <FreshnessNote sources={['QUERY_HISTORY', 'LOGIN_HISTORY', 'ACCESS_HISTORY']} />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div role="radiogroup" aria-label="Usage window" className="inline-flex rounded-[3px] border border-foreground/70 p-0.5">
          {WINDOWS.map((w) => (
            <button
              key={w}
              role="radio"
              aria-checked={windowDays === w}
              onClick={() => url.set({ window: w === 30 ? null : w, upage: null, rpage: null, epage: null })}
              className={cn(
                'min-w-12 rounded-[2px] px-3 py-1.5 text-sm tabular transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                windowDays === w ? 'bg-foreground text-background' : 'hover:bg-accent',
              )}
            >
              {w}d
            </button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={managed}
            onChange={(e) => url.set({ managed: e.target.checked ? 1 : null, upage: null })}
            className="h-4 w-4 accent-[var(--foreground)]"
          />
          Include Snowflake-managed users
        </label>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => refresh.mutate()}
          aria-live="polite"
          title={
            outcome?.kind === 'failed'
              ? outcome.message
              : 'Fill the latency gap from INFORMATION_SCHEMA and rebuild the tables (takes a few minutes)'
          }
        >
          <RefreshCw className={cn('h-4 w-4', busy && 'animate-spin')} />
          {label}
        </Button>
        <ThemeToggle />
      </div>
    </header>
  );
}

function Footnote() {
  return (
    <footer className="mt-16 grid gap-6 border-t border-border pt-6 text-xs leading-relaxed text-muted-foreground md:grid-cols-3">
      <p>
        <strong className="text-foreground">Sources.</strong> Effective privileges are resolved recursively from
        GRANTS_TO_USERS and GRANTS_TO_ROLES, including database roles. Usage comes from ACCESS_HISTORY (objects read,
        written and DDL), QUERY_HISTORY (query types, warehouses, primary role) and Cortex AI usage history. All dates are
        UTC; ACCOUNT_USAGE lags up to ~3 hours.
      </p>
      <p>
        <strong className="text-foreground">Signal.</strong> <em>high</em>: the object or feature use is recorded per
        user. <em>medium</em>: inferred from query types. <em>low</em>: any activity on the object counts. <em>no signal</em>:
        Snowflake records nothing per user (for example USAGE on an integration or secret). Review those by hand; they
        are never counted as unused.
      </p>
      <p>
        <strong className="text-foreground">Nothing is executed.</strong> Scripts are drafts for review. Privileges
        belong to roles, so revoking one from a role affects all of its members; the script says who else still uses each
        privilege and leaves those statements commented out.
      </p>
    </footer>
  );
}
