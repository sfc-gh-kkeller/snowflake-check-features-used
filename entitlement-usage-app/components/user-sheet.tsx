'use client';

import { Check, Confidence, EmptyState, ErrorState, LoadingRows, Pager } from '@/components/bits';
import { keyOfGrant, useSelection } from '@/components/selection';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { UserTypeBadge } from '@/components/users-panel';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';

type UserResponse = {
  profile: Row;
  roles: Row[];
  counts: Row[];
  entitlements: Row[];
  total: number;
  page: number;
  pageSize: number;
};

const CATEGORIES = [
  ['actionable', 'Features, data & containers'],
  ['feature', 'Features'],
  ['data', 'Data access'],
  ['container', 'DB / schema usage'],
  ['ownership', 'Ownership'],
  ['all', 'Everything'],
] as const;
const STATUSES = [
  ['unused', 'Unused'],
  ['used', 'Used'],
  ['pending', 'Pending'],
  ['unverifiable', 'No signal'],
  ['all', 'All'],
] as const;

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-1">
      {options.map(([v, l]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            'rounded-[3px] border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === v ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-accent',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function UserSheet({ windowDays }: { windowDays: number }) {
  const url = useUrlState();
  const user = url.get('user');
  const category = url.get('ecat', 'actionable') as (typeof CATEGORIES)[number][0];
  const status = url.get('estatus', 'unused') as (typeof STATUSES)[number][0];
  const page = num(url.get('epage', '0'));
  const sel = useSelection();

  const { data, error, isPending } = useQuery({
    enabled: !!user,
    queryKey: ['user', user, windowDays, category, status, page],
    queryFn: () =>
      getJson<UserResponse>(
        `/api/user?name=${encodeURIComponent(user)}&window=${windowDays}&category=${category}&status=${status}&page=${page}`,
      ),
    placeholderData: (prev) => (prev?.profile?.USER_NAME === user ? prev : undefined),
  });

  const selectable = (data?.entitlements ?? []).filter((e) => e.PRIVILEGE !== 'OWNERSHIP');
  const allOnPage = selectable.length > 0 && selectable.every((e) => sel.entitlements.has(String(e.ENTITLEMENT_ID)));
  const someOnPage = selectable.some((e) => sel.entitlements.has(String(e.ENTITLEMENT_ID)));

  return (
    <Sheet open={!!user} onOpenChange={(o) => !o && url.set({ user: null, epage: null, ecat: null, estatus: null })}>
      <SheetContent side="right" className="w-full overflow-y-auto bg-card p-0 sm:max-w-3xl">
        <SheetHeader className="border-b border-border px-6 pb-5 pt-6">
          <SheetTitle className="break-all pr-8 font-mono text-lg font-medium">{user}</SheetTitle>
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {data && (
                <>
                  <UserTypeBadge type={data.profile.USER_TYPE ?? 'PERSON'} disabled={data.profile.DISABLED} />
                  {data.profile.EMAIL && <span className="break-all">{String(data.profile.EMAIL)}</span>}
                  <span>default role {String(data.profile.DEFAULT_ROLE ?? '—')}</span>
                  <span>
                    last login {data.profile.LAST_SUCCESS_LOGIN ? formatRelative(data.profile.LAST_SUCCESS_LOGIN) : 'never'}
                  </span>
                </>
              )}
            </div>
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-8 px-6 py-6 pb-28">
          {error && <ErrorState error={error} />}
          {isPending && !data && <LoadingRows rows={8} />}

          {data && (
            <>
              <section aria-label="Category counts" className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                {(['DATA ACCESS', 'FEATURE', 'CONTAINER', 'OWNERSHIP'] as const).map((c) => {
                  const row = data.counts.find((x) => x.CATEGORY === c);
                  return (
                    <div key={c} className="min-w-0 border-t border-foreground/70 pt-2">
                      <p className="truncate text-xs text-muted-foreground">{c.toLowerCase()}</p>
                      <p className="font-display text-2xl tabular">
                        <span className={num(row?.UNUSED) ? 'text-redline' : ''}>{formatNumber(row?.UNUSED ?? 0)}</span>
                        <span className="text-base text-muted-foreground"> / {formatNumber(row?.TOTAL ?? 0)}</span>
                      </p>
                      <p className="text-[11px] text-muted-foreground">unused in {windowDays}d</p>
                    </div>
                  );
                })}
              </section>

              <section aria-labelledby="roles-h" className="space-y-2">
                <h3 id="roles-h" className="font-display text-xl font-medium">
                  Roles granted directly
                </h3>
                <p className="text-sm text-muted-foreground">
                  A role is <span className="text-redline">stale</span> when the user neither ran queries with it as the
                  primary role nor used any privilege only it provides in the last {windowDays} days.
                </p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8" />
                      <TableHead>Role</TableHead>
                      <TableHead numeric>Only via this role</TableHead>
                      <TableHead className="hidden sm:table-cell">Last primary use</TableHead>
                      <TableHead>Last needed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.roles.map((r) => {
                      const ref = { user, role: String(r.ROLE_NAME) };
                      const stale = r.STALE === true || r.STALE === 'true';
                      const isPublic = r.ROLE_NAME === 'PUBLIC';
                      return (
                        <TableRow key={String(r.ROLE_NAME)}>
                          <TableCell className="relative">
                            {stale && !isPublic && <span className="absolute inset-y-2 left-0 w-0.5 bg-redline" aria-hidden />}
                            <Check
                              label={`Select role ${ref.role} for revoke`}
                              disabled={isPublic}
                              checked={sel.roleGrants.has(keyOfGrant(ref))}
                              onChange={(on) => sel.toggleGrant(ref, on)}
                            />
                          </TableCell>
                          <TableCell className={cn('font-mono text-[13px]', stale && !isPublic && 'redline')}>
                            {ref.role}
                          </TableCell>
                          <TableCell numeric>
                            {formatNumber(r.PRIVILEGES_EXCLUSIVE)}
                            <span className="text-muted-foreground"> / {formatNumber(r.PRIVILEGES_TOTAL)}</span>
                          </TableCell>
                          <TableCell className="hidden text-sm sm:table-cell">{formatDate(r.LAST_PRIMARY_USE)}</TableCell>
                          <TableCell className={cn('text-sm', stale && !isPublic && 'text-redline')}>
                            {isPublic ? 'implicit' : r.LAST_NEEDED_DATE ? formatDate(r.LAST_NEEDED_DATE) : 'never'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </section>

              <section aria-labelledby="ent-h" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 id="ent-h" className="font-display text-xl font-medium">
                    Effective entitlements
                  </h3>
                  <span className="text-sm text-muted-foreground tabular">{formatNumber(data.total)} rows</span>
                </div>
                <div className="flex flex-col gap-2">
                  <Segmented label="Category" value={category} options={CATEGORIES} onChange={(v) => url.set({ ecat: v, epage: null })} />
                  <Segmented label="Status" value={status} options={STATUSES} onChange={(v) => url.set({ estatus: v, epage: null })} />
                </div>
                {!data.entitlements.length ? (
                  <EmptyState>Nothing in this view.</EmptyState>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-8">
                          <Check
                            label="Select all selectable rows on this page"
                            disabled={!selectable.length}
                            checked={allOnPage}
                            indeterminate={someOnPage}
                            onChange={(on) =>
                              selectable.forEach((e) =>
                                sel.toggleEntitlement(
                                  { id: String(e.ENTITLEMENT_ID), user, label: String(e.FEATURE_NAME) },
                                  on,
                                ),
                              )
                            }
                          />
                        </TableHead>
                        <TableHead>Privilege · object</TableHead>
                        <TableHead className="hidden md:table-cell">Granted via</TableHead>
                        <TableHead numeric>Uses {windowDays}d</TableHead>
                        <TableHead className="hidden sm:table-cell">Last used</TableHead>
                        <TableHead>Signal</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.entitlements.map((e) => {
                        const id = String(e.ENTITLEMENT_ID);
                        const unused = num(e.USES_WINDOW) === 0 && e.SIGNAL !== 'NONE' && e.SIGNAL !== 'PENDING';
                        const canSelect = e.PRIVILEGE !== 'OWNERSHIP';
                        return (
                          <TableRow key={id}>
                            <TableCell>
                              <Check
                                label={`Select ${e.PRIVILEGE} on ${e.OBJECT_FQN ?? 'account'}`}
                                disabled={!canSelect}
                                checked={sel.entitlements.has(id)}
                                onChange={(on) => sel.toggleEntitlement({ id, user, label: String(e.FEATURE_NAME) }, on)}
                              />
                            </TableCell>
                            <TableCell className="max-w-[18rem]">
                              <div className="text-[13px] font-medium">{String(e.FEATURE_NAME)}</div>
                              <div
                                className={cn('truncate font-mono text-[12px] text-muted-foreground', unused && 'redline')}
                                title={`${e.PRIVILEGE} on ${e.GRANTED_ON} ${e.OBJECT_FQN ?? ''}`}
                              >
                                {String(e.PRIVILEGE)} · {String(e.GRANTED_ON).toLowerCase()} {e.OBJECT_FQN ? String(e.OBJECT_FQN) : ''}
                              </div>
                            </TableCell>
                            <TableCell className="hidden max-w-[12rem] md:table-cell">
                              <div className="truncate font-mono text-[12px]" title={String(e.EXAMPLE_PATH ?? '')}>
                                {String(e.GRANTING_ROLES)}
                              </div>
                            </TableCell>
                            <TableCell numeric className={unused ? 'text-redline' : ''}>
                              {formatNumber(e.USES_WINDOW)}
                            </TableCell>
                            <TableCell className="hidden text-sm sm:table-cell">{formatDate(e.LAST_USED_DATE)}</TableCell>
                            <TableCell>
                              <Confidence value={String(e.SIGNAL)} />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
                <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => url.set({ epage: p })} />
                <p className="text-xs text-muted-foreground">
                  Selected entitlements become <code className="font-mono">REVOKE … FROM ROLE</code> on every role that
                  grants them. Those affect all members of the role, so the script notes who else still uses each one.
                </p>
                {status !== 'unused' && (
                  <Button variant="link" className="h-auto p-0 text-redline" onClick={() => url.set({ estatus: 'unused', epage: null })}>
                    Show only unused
                  </Button>
                )}
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
