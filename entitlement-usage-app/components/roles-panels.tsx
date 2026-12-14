'use client';

import { Check, Confidence, EmptyState, ErrorState, LoadingRows, Pager, SearchBox } from '@/components/bits';
import { keyOfGrant, keyOfPriv, type RolePrivRef, useSelection } from '@/components/selection';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { UserTypeBadge } from '@/components/users-panel';
import { getJson, num, type Row, useUrlState } from '@/lib/client';
import { formatDate, formatNumber } from '@/lib/format';
import { useQuery } from '@tanstack/react-query';

type RolesResponse = { rows: Row[]; total: number; page: number; pageSize: number };

function useRoles(view: 'grants' | 'privileges', windowDays: number, managed: boolean) {
  const url = useUrlState();
  const q = url.get('rq');
  const page = num(url.get('rpage', '0'));
  const query = useQuery({
    queryKey: ['roles', view, windowDays, managed, q, page],
    queryFn: () =>
      getJson<RolesResponse>(
        `/api/roles?view=${view}&window=${windowDays}&managed=${managed ? 1 : 0}&q=${encodeURIComponent(q)}&page=${page}`,
      ),
    placeholderData: (prev) => prev,
  });
  return { ...query, url, q, page };
}

/** Role grants to users that the user did not need in the window. */
export function StaleGrantsPanel({ windowDays, managed }: { windowDays: number; managed: boolean }) {
  const { data, error, isPending, url, q, page } = useRoles('grants', windowDays, managed);
  const sel = useSelection();
  const rows = data?.rows ?? [];
  const refs = rows.map((r) => ({ user: String(r.USER_NAME), role: String(r.ROLE_NAME) }));
  const all = refs.length > 0 && refs.every((g) => sel.roleGrants.has(keyOfGrant(g)));
  const some = refs.some((g) => sel.roleGrants.has(keyOfGrant(g)));

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Roles the user did not use as primary role and whose exclusive privileges went unused in the last {windowDays}{' '}
          days. Roles with <strong className="text-foreground">0 exclusive privileges</strong> are fully redundant for
          that user.
        </p>
        <SearchBox value={q} onChange={(v) => url.set({ rq: v, rpage: null })} placeholder="Filter user or role" label="Filter stale grants" />
      </div>
      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !rows.length && <EmptyState>No stale role grants in this window.</EmptyState>}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Check
                  label="Select all on this page"
                  checked={all}
                  indeterminate={some}
                  onChange={(on) => refs.forEach((g) => sel.toggleGrant(g, on))}
                />
              </TableHead>
              <TableHead>User</TableHead>
              <TableHead className="hidden sm:table-cell">Role</TableHead>
              <TableHead numeric>Exclusive privileges</TableHead>
              <TableHead className="hidden md:table-cell">Last needed</TableHead>
              <TableHead className="hidden lg:table-cell">Granted</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => {
              const ref = refs[i];
              return (
                <TableRow key={keyOfGrant(ref)}>
                  <TableCell>
                    <Check
                      label={`Select ${ref.role} for ${ref.user}`}
                      checked={sel.roleGrants.has(keyOfGrant(ref))}
                      onChange={(on) => sel.toggleGrant(ref, on)}
                    />
                  </TableCell>
                  <TableCell className="max-w-[14rem]">
                    <button
                      className="block max-w-full truncate text-left font-mono text-[13px] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => url.set({ user: ref.user })}
                      title={ref.user}
                    >
                      {ref.user}
                    </button>
                    <div className="redline truncate font-mono text-xs text-muted-foreground sm:hidden">{ref.role}</div>
                    <UserTypeBadge type={r.USER_TYPE} disabled={r.DISABLED} />
                  </TableCell>
                  <TableCell className="redline hidden max-w-[12rem] truncate font-mono text-[13px] sm:table-cell" title={ref.role}>
                    {ref.role}
                  </TableCell>
                  <TableCell numeric>
                    {formatNumber(r.PRIVILEGES_EXCLUSIVE)}
                    <span className="text-muted-foreground"> / {formatNumber(r.PRIVILEGES_TOTAL)}</span>
                  </TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {r.LAST_NEEDED_DATE ? formatDate(r.LAST_NEEDED_DATE) : <span className="text-redline">never</span>}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                    {formatDate(r.GRANTED_AT)}
                    {r.GRANTED_BY ? ` by ${String(r.GRANTED_BY)}` : ''}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => url.set({ rpage: p })} />}
    </div>
  );
}

/** Privileges on a role that no member used in the window: revoke once, for everyone. */
export function UnusedRolePrivilegesPanel({ windowDays }: { windowDays: number }) {
  const { data, error, isPending, url, q, page } = useRoles('privileges', windowDays, true);
  const sel = useSelection();
  const rows = data?.rows ?? [];
  const refs: RolePrivRef[] = rows.map((r) => ({
    roleKey: String(r.ROLE_KEY),
    privilege: String(r.PRIVILEGE),
    grantedOn: String(r.GRANTED_ON),
    objectFqn: r.OBJECT_FQN === null ? null : String(r.OBJECT_FQN),
  }));
  const all = refs.length > 0 && refs.every((p) => sel.rolePrivileges.has(keyOfPriv(p)));
  const some = refs.some((p) => sel.rolePrivileges.has(keyOfPriv(p)));

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Privileges granted to a role where <strong className="text-foreground">no member</strong> (direct or inherited)
          used them in the last {windowDays} days. Revoking these tightens the role for everyone at once.
        </p>
        <SearchBox value={q} onChange={(v) => url.set({ rq: v, rpage: null })} placeholder="Filter role, object, privilege" label="Filter unused role privileges" />
      </div>
      {error && <ErrorState error={error} />}
      {isPending && <LoadingRows />}
      {data && !rows.length && <EmptyState>Every role privilege was used by someone in this window.</EmptyState>}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Check
                  label="Select all on this page"
                  checked={all}
                  indeterminate={some}
                  onChange={(on) => refs.forEach((p) => sel.togglePriv(p, on))}
                />
              </TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Privilege · object</TableHead>
              <TableHead numeric>Members</TableHead>
              <TableHead className="hidden md:table-cell">Last used by anyone</TableHead>
              <TableHead className="hidden sm:table-cell">Signal</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => {
              const ref = refs[i];
              return (
                <TableRow key={keyOfPriv(ref)}>
                  <TableCell>
                    <Check
                      label={`Select ${ref.privilege} on ${ref.objectFqn ?? 'account'} for ${ref.roleKey}`}
                      checked={sel.rolePrivileges.has(keyOfPriv(ref))}
                      onChange={(on) => sel.togglePriv(ref, on)}
                    />
                  </TableCell>
                  <TableCell className="max-w-[11rem] truncate font-mono text-[13px]" title={ref.roleKey}>
                    {ref.roleKey}
                    {r.ROLE_TYPE === 'DATABASE_ROLE' && <span className="ml-1 text-[10px] text-muted-foreground">db role</span>}
                  </TableCell>
                  <TableCell className="max-w-[20rem]">
                    <div className="text-[13px] font-medium">{String(r.FEATURE_NAME)}</div>
                    <div className="redline truncate font-mono text-[12px] text-muted-foreground" title={String(r.OBJECT_FQN ?? '')}>
                      {ref.privilege} · {ref.grantedOn.toLowerCase()} {ref.objectFqn ?? ''}
                    </div>
                  </TableCell>
                  <TableCell numeric>{formatNumber(r.MEMBER_USERS)}</TableCell>
                  <TableCell className="hidden text-sm md:table-cell">
                    {r.LAST_USED_BY_ANY_MEMBER ? formatDate(r.LAST_USED_BY_ANY_MEMBER) : <span className="text-redline">never</span>}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Confidence value={String(r.CONFIDENCE)} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => url.set({ rpage: p })} />}
    </div>
  );
}
