'use client';

import { NetworkAnomalies } from '@/components/network-anomalies';
import { NetworkClients } from '@/components/network-clients';
import { FreshnessNote } from '@/components/freshness-note';
import { NetworkPolicy } from '@/components/network-policy';
import { ThemeToggle } from '@/components/theme-toggle';
import { useUrlState } from '@/lib/client';
import { cn } from '@/lib/utils';
import { parseWindow, WINDOWS } from '@/lib/windows';
import Link from 'next/link';

const TABS = [
  ['clients', 'Clients & IPs'],
  ['anomalies', 'Anomalies'],
  ['policy', 'Allow-list'],
] as const;
type Tab = (typeof TABS)[number][0];

export function NetworkDashboard() {
  const url = useUrlState();
  const windowDays = parseWindow(url.get('window'));
  const tab = (TABS.find(([t]) => t === url.get('tab'))?.[0] ?? 'clients') as Tab;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-8">
      <header className="flex flex-col gap-5 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Link href="/" className="font-mono text-xs text-muted-foreground underline-offset-4 hover:underline">
            ← Entitlement usage
          </Link>
          <h1 className="font-display text-3xl font-medium tracking-tight sm:text-4xl">Network</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Which client IPs connect, as whom, with which auth methods, what looks unusual against each user&apos;s own
            baseline, and which allow-list entries are no longer used. Recommendations are drafts for review; nothing is
            changed.
          </p>
          <FreshnessNote sources={['LOGIN_HISTORY', 'INGRESS_NETWORK_ACCESS_HISTORY']} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div role="radiogroup" aria-label="Activity window" className="inline-flex rounded-[3px] border border-foreground/70 p-0.5">
            {WINDOWS.map((w) => (
              <button
                key={w}
                role="radio"
                aria-checked={windowDays === w}
                onClick={() => url.set({ window: w === 30 ? null : w, page: null })}
                className={cn(
                  'min-w-12 rounded-[2px] px-3 py-1.5 text-sm tabular transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  windowDays === w ? 'bg-foreground text-background' : 'hover:bg-accent',
                )}
              >
                {w}d
              </button>
            ))}
          </div>
          <ThemeToggle />
        </div>
      </header>

      <nav aria-label="Network views" className="mt-8 flex gap-1 overflow-x-auto border-b border-foreground/80">
        {TABS.map(([t, label]) => (
          <button
            key={t}
            onClick={() => url.set({ tab: t === 'clients' ? null : t, page: null })}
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
        {tab === 'clients' && <NetworkClients windowDays={windowDays} />}
        {tab === 'anomalies' && <NetworkAnomalies />}
        {tab === 'policy' && <NetworkPolicy windowDays={windowDays} />}
      </div>
    </div>
  );
}
