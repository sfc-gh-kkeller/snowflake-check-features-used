'use client';

import { ErrorState, ShareStrip } from '@/components/bits';
import { CountUp } from '@/components/count-up';
import { Skeleton } from '@/components/ui/skeleton';
import { getJson, num, type Row } from '@/lib/client';
import { formatNumber, formatPercent } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';

type Summary = { window: number; categories: Row[]; headline: Row | null };

const CATEGORY_LABEL: Record<string, { title: string; hint: string }> = {
  'DATA ACCESS': { title: 'Data access', hint: 'SELECT / INSERT / … on tables, views, stages' },
  FEATURE: { title: 'Features', hint: 'CREATE <object>, Cortex AI, tasks, warehouses, policies, …' },
  CONTAINER: { title: 'Database & schema usage', hint: 'USAGE on databases and schemas' },
  OWNERSHIP: { title: 'Ownership', hint: 'Owned objects (cannot be revoked, only transferred)' },
};

export function useSummary(windowDays: number, managed: boolean) {
  return useQuery({
    queryKey: ['summary', windowDays, managed],
    queryFn: () => getJson<Summary>(`/api/summary?window=${windowDays}&managed=${managed ? 1 : 0}`),
  });
}

export function Hero({ windowDays, managed }: { windowDays: number; managed: boolean }) {
  const { data, error, isPending } = useSummary(windowDays, managed);

  if (error) return <ErrorState error={error} />;
  const h = data?.headline;
  const measured = num(h?.MEASURED);
  const unused = num(h?.UNUSED);
  const share = measured ? unused / measured : 0;

  return (
    <section className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14" aria-label="Summary">
      <div className="ledger-paper relative min-w-0 border-l-[3px] border-redline pl-6 pt-1 animate-rise">
        <p className="text-sm text-muted-foreground">Not used in the last {windowDays} days</p>
        {isPending ? (
          <Skeleton className="mt-3 h-28 w-64" />
        ) : (
          <p
            className="font-display text-[88px] font-medium leading-[0.95] tracking-tight text-redline tabular sm:text-[132px]"
            aria-label={`${formatPercent(share, 0)} of measured entitlements unused`}
          >
            <CountUp value={share} format={(n) => formatPercent(n, 0)} />
          </p>
        )}
        <div className="mt-4 max-w-md text-[15px] leading-relaxed">
          {isPending ? (
            <Skeleton className="h-12 w-full" />
          ) : (
            <>
              Of <strong className="tabular">{formatNumber(measured)}</strong> feature and data-access entitlements
              that leave a usage trail, <strong className="tabular text-redline">{formatNumber(unused)}</strong> were not
              exercised, spread across <strong className="tabular">{formatNumber(h?.USERS_WITH_UNUSED)}</strong> users.{' '}
              <span className="text-muted-foreground">
                <span className="tabular">{formatNumber(h?.INFERRED_UNUSED)}</span> more no-signal entitlements are
                inferred unused, and <span className="tabular">{formatNumber(h?.CANDIDATE_UNUSED)}</span> more are
                heuristic candidates to verify.{' '}
                {num(h?.PENDING_UNUSED) > 0 && (
                  <>
                    <span className="tabular">{formatNumber(h?.PENDING_UNUSED)}</span> are pending: the holder was
                    active after the newest object-access record.{' '}
                  </>
                )}<span className="tabular">{formatNumber(h?.STALE_ROLE_GRANTS)}</span> of{' '}
                <span className="tabular">{formatNumber(h?.ROLE_GRANTS)}</span> role grants were not needed at all.
              </span>
            </>
          )}
        </div>
      </div>

      <div className="min-w-0 space-y-5 animate-rise" style={{ animationDelay: '120ms' }}>
        <div className="flex items-baseline justify-between gap-4 border-b border-foreground/80 pb-2">
          <h2 className="font-display text-xl font-medium">Ledger by category</h2>
          <Legend />
        </div>
        {isPending && <Skeleton className="h-48 w-full" />}
        {data?.categories.map((c, i) => {
          const cat = String(c.CATEGORY);
          const meta = CATEGORY_LABEL[cat] ?? { title: cat, hint: '' };
          const used = num(c.USED);
          const un = num(c.UNUSED);
          const nv = num(c.UNVERIFIABLE);
          return (
            <div key={cat} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 gap-y-1.5">
              <div className="min-w-0">
                <p className="font-medium">{meta.title}</p>
                <p className="truncate text-xs text-muted-foreground">{meta.hint}</p>
              </div>
              <p className="text-right text-sm tabular">
                <span className="text-redline">{formatNumber(un)}</span>
                <span className="text-muted-foreground"> / {formatNumber(num(c.TOTAL))}</span>
              </p>
              <ShareStrip
                used={used}
                unused={un}
                unverifiable={nv}
                delay={200 + i * 90}
                className="col-span-2"
                label={`${meta.title}: ${used} used, ${un} unused, ${nv} without usage signal`}
              />
            </div>
          );
        })}
        <p className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
          <span>
            <span className="tabular">{formatNumber(h?.USERS)}</span> users in scope
          </span>
          <span>
            <span className="tabular">{formatNumber(h?.ACTIVE_USERS)}</span> logged in within {windowDays}d
          </span>
          <span>
            <span className="tabular">{formatNumber(h?.DISABLED_USERS)}</span> disabled accounts still in scope
          </span>
        </p>
      </div>
    </section>
  );
}

function Legend() {
  const item = (cls: string, label: string, style?: React.CSSProperties) => (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-2.5 rounded-[1px] ${cls}`} style={style} />
      {label}
    </span>
  );
  return (
    <span className="flex flex-wrap justify-end gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {item('bg-sage', 'used')}
      {item('bg-redline', 'unused')}
      {item('', 'no signal', {
        backgroundImage: 'repeating-linear-gradient(135deg, var(--unverified) 0 2px, transparent 2px 5px)',
      })}
    </span>
  );
}
