/**
 * Builds review-only REVOKE scripts. Nothing here executes SQL: the app shows the script
 * and the security reviewer runs it themselves.
 *
 * Privileges in Snowflake are held by roles, never by users, so an unused user entitlement
 * becomes either "revoke the role from the user" or "revoke the privilege from the role".
 * The second affects every member of that role, so the script records who else uses it.
 */

export type RoleGrantItem = {
  kind: 'role_grant';
  user: string;
  role: string;
  lastNeeded: string | null;
  exclusivePrivileges: number;
  /** The user was active after ACCESS_HISTORY's newest record; recent object use is not visible yet. */
  pending?: boolean;
};

export type RolePrivilegeItem = {
  kind: 'role_privilege';
  roleKey: string;
  roleType: string; // ROLE | DATABASE_ROLE
  privilege: string;
  grantedOn: string;
  rawName: string | null;
  tableCatalog: string | null;
  tableSchema: string | null;
  memberUsers: number;
  lastUsedByAnyMember: string | null;
  /** Users in this role that used the privilege inside the window (excluding the requester, if any). */
  usedInWindowBy: number;
  /** Members (excluding the requester) active after ACCESS_HISTORY's newest record. */
  pendingMembers?: number;
};

export type ScriptItem = RoleGrantItem | RolePrivilegeItem;

/** Roles a revoke should never be generated for automatically. */
const PROTECTED_ROLES = new Set(['PUBLIC']);
const SYSTEM_ROLES = new Set(['ACCOUNTADMIN', 'SECURITYADMIN', 'USERADMIN', 'SYSADMIN', 'ORGADMIN', 'GLOBALORGADMIN']);

/** Quote one identifier exactly as stored (case and specials preserved). */
export function q(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Split on commas that are not inside parentheses: "A NUMBER(38,0), B VARCHAR" → 2 parts. */
function splitTopLevel(s: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/**
 * GRANTS_TO_ROLES names functions/procedures as `NAME(ARG1 TYPE, ARG2 TYPE):RETURNTYPE`.
 * REVOKE needs `NAME(TYPE, TYPE)`.
 */
export function routineSignature(raw: string): { name: string; args: string } {
  const open = raw.indexOf('(');
  if (open < 0) return { name: raw, args: '()' };
  const name = raw.slice(0, open);
  let depth = 0;
  let close = -1;
  for (let i = open; i < raw.length; i++) {
    if (raw[i] === '(') depth++;
    if (raw[i] === ')') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  const inner = raw.slice(open + 1, close < 0 ? raw.length : close);
  const types = splitTopLevel(inner).map((arg) => {
    const m = arg.match(/^\S+\s+(.+)$/);
    return (m ? m[1] : arg).replace(/\s+DEFAULT\s+.*$/i, '').trim();
  });
  return { name, args: `(${types.join(', ')})` };
}

function grantee(roleKey: string, roleType: string): string {
  if (roleType === 'DATABASE_ROLE') {
    const dot = roleKey.indexOf('.');
    return `DATABASE ROLE ${q(roleKey.slice(0, dot))}.${q(roleKey.slice(dot + 1))}`;
  }
  return `ROLE ${q(roleKey)}`;
}

/** The securable in REVOKE ... ON <type> <name>. Null when no statement can be produced. */
export function securable(item: RolePrivilegeItem): string | null {
  const { grantedOn, rawName, tableCatalog, tableSchema } = item;
  if (grantedOn === 'ACCOUNT') return 'ACCOUNT';
  if (!rawName) return null;
  if (grantedOn === 'DATABASE') return `DATABASE ${q(rawName)}`;
  if (grantedOn === 'SCHEMA' && tableCatalog) return `SCHEMA ${q(tableCatalog)}.${q(rawName)}`;
  const prefix = [tableCatalog, tableSchema].filter(Boolean).map((p) => q(p as string)).join('.');
  if (grantedOn === 'FUNCTION' || grantedOn === 'PROCEDURE') {
    const { name, args } = routineSignature(rawName);
    return `${grantedOn} ${prefix ? `${prefix}.` : ''}${q(name)}${args}`;
  }
  return `${grantedOn} ${prefix ? `${prefix}.` : ''}${q(rawName)}`;
}

export function statementFor(item: ScriptItem): { sql: string | null; notes: string[] } {
  const notes: string[] = [];
  if (item.kind === 'role_grant') {
    if (PROTECTED_ROLES.has(item.role)) return { sql: null, notes: ['PUBLIC is granted to every user and cannot be revoked.'] };
    if (SYSTEM_ROLES.has(item.role)) notes.push(`${item.role} is a system role — confirm break-glass access is preserved`);
    notes.push(
      item.lastNeeded ? `last needed ${item.lastNeeded}` : 'no recorded use in the lookback period',
      `${item.exclusivePrivileges} privilege(s) only reachable through this role`,
    );
    return { sql: `REVOKE ROLE ${q(item.role)} FROM USER ${q(item.user)};`, notes };
  }

  if (item.privilege === 'OWNERSHIP') {
    return { sql: null, notes: ['OWNERSHIP cannot be revoked; transfer it with GRANT OWNERSHIP ... COPY CURRENT GRANTS.'] };
  }
  notes.push(
    `${item.memberUsers} member user(s)`,
    item.lastUsedByAnyMember ? `last used by any member ${item.lastUsedByAnyMember}` : 'never used by any member in the lookback period',
  );
  if (SYSTEM_ROLES.has(item.roleKey)) notes.push(`${item.roleKey} is a system role`);
  if (item.roleKey === 'PUBLIC') notes.push('PUBLIC reaches every user in the account');
  const container = item.grantedOn === 'DATABASE' ? item.rawName : item.tableCatalog;
  if (container?.toUpperCase().startsWith('SNOWFLAKE') || item.rawName?.toUpperCase().startsWith('SNOWFLAKE.')) {
    notes.push('Snowflake-managed object — revoking may disable a built-in feature');
  }

  let sql: string | null;
  if (item.grantedOn === 'DATABASE_ROLE') {
    const [db, ...rest] = (item.rawName ?? '').split('.');
    sql = rest.length
      ? `REVOKE DATABASE ROLE ${q(db)}.${q(rest.join('.'))} FROM ${grantee(item.roleKey, item.roleType)};`
      : null;
  } else {
    const target = securable(item);
    sql = target ? `REVOKE ${item.privilege} ON ${target} FROM ${grantee(item.roleKey, item.roleType)};` : null;
  }
  if (!sql) notes.push('could not derive an object name; revoke manually');
  return { sql, notes };
}

/** Render the full script. Items still used by other members in the window stay commented out. */
export function buildScript(
  items: ScriptItem[],
  opts: { windowDays: number; generatedAt: string; account?: string; objectAccessCutoff?: string | null },
): string {
  const lines: string[] = [
    '-- ============================================================================',
    '-- Least-privilege review script (REVIEW BEFORE RUNNING — nothing was executed)',
    `-- Generated ${opts.generatedAt} UTC${opts.account ? ` for ${opts.account}` : ''}`,
    `-- Usage window: last ${opts.windowDays} days (ACCOUNT_USAGE, plus live INFORMATION_SCHEMA for the latency gap)`,
    ...(opts.objectAccessCutoff
      ? [`-- Object-level access is known up to ${opts.objectAccessCutoff}; later activity is not yet attributed.`]
      : []),
    '-- Rollback: each REVOKE can be reversed with the matching GRANT.',
    '-- ============================================================================',
    '',
    'USE ROLE SECURITYADMIN;  -- or the role that owns the grants',
    '',
  ];
  const roleGrants = items.filter((i): i is RoleGrantItem => i.kind === 'role_grant');
  const privs = items.filter((i): i is RolePrivilegeItem => i.kind === 'role_privilege');

  if (roleGrants.length) {
    lines.push('-- Role grants not needed by the user in the window', '');
    for (const item of roleGrants) {
      const { sql, notes } = statementFor(item);
      if (item.pending && sql) notes.unshift('PENDING: user active after the newest object-access record — left commented out');
      lines.push(`-- ${item.user} ← ${item.role}: ${notes.join('; ')}`);
      lines.push(sql ? (item.pending ? `-- ${sql}` : sql) : '-- (skipped)', '');
    }
  }
  if (privs.length) {
    lines.push('-- Privileges no member of the role used in the window', '');
    for (const item of privs) {
      const { sql, notes } = statementFor(item);
      const blocked = item.usedInWindowBy > 0 || (item.pendingMembers ?? 0) > 0;
      if ((item.pendingMembers ?? 0) > 0)
        notes.unshift(`PENDING: ${item.pendingMembers} member(s) active after the newest object-access record — left commented out`);
      if (item.usedInWindowBy > 0) notes.unshift(`STILL USED by ${item.usedInWindowBy} other member(s) in the window — left commented out`);
      lines.push(`-- ${item.roleKey}: ${item.privilege} on ${item.grantedOn}${item.rawName ? ` ${item.rawName}` : ''}`);
      lines.push(`--   ${notes.join('; ')}`);
      lines.push(sql ? (blocked ? `-- ${sql}` : sql) : '-- (skipped)', '');
    }
  }
  if (!roleGrants.length && !privs.length) lines.push('-- No items selected.');
  return lines.join('\n');
}
