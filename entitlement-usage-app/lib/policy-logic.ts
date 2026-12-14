import { entryMatches, ipv4ToInt } from '@/lib/cidr';

/** Pure allow-list logic for the Network page. No Snowflake calls here, so it is unit-tested directly. */

export type Activity = {
  CLIENT_IP: string;
  LAST_SEEN: string | null;
  DAYS_SINCE_SEEN: number | null;
  LOGINS_LOOKBACK: number;
  REQUESTS_30D: number;
};

export type EntryStatus = 'active' | 'unused' | 'never_seen';

export type EntryReport = {
  entry: string;
  status: EntryStatus;
  matchedIps: number;
  lastSeen: string | null;
  daysSinceSeen: number | null;
  requests30d: number;
  saasRules: string[];
  internal: boolean;
};

/** Entries in the order listed. Snowflake can store the same address twice, so repeats are dropped. */
export function parseAllowList(value: string | null | undefined): string[] {
  const entries = (value ?? '')
    .split(',')
    .map((s) => s.trim().replace(/^\[|\]$/g, '').trim())
    .filter(Boolean);
  return [...new Set(entries)];
}

/** RFC 1918 and the 0.0.0.0 placeholder: internal traffic that may come from VPN or infrastructure. */
export function isInternal(entry: string): boolean {
  const ip = ipv4ToInt(entry.split('/')[0]);
  if (ip === null) return false;
  const inRange = (a: string, bits: number) => {
    const base = ipv4ToInt(a)!;
    const size = 2 ** (32 - bits);
    return ip >= Math.floor(base / size) * size && ip < Math.floor(base / size) * size + size;
  };
  return inRange('10.0.0.0', 8) || inRange('172.16.0.0', 12) || inRange('192.168.0.0', 16) || ip === 0;
}

/**
 * Classify each allow-list entry against observed activity within the lookback.
 * `unused` = the entry matches IPs, but none were seen within `days`.
 * `never_seen` = no IP covered by the entry had any activity in the lookback.
 */
export function classifyEntries(
  entries: string[],
  activity: Activity[],
  days: number,
  saas: { rule: string; cidr: string }[] = [],
): EntryReport[] {
  return entries.map((entry) => {
    const matched = activity.filter((a) => entryMatches(entry, a.CLIENT_IP));
    // IP_ACTIVITY only holds IPs with activity inside the lookback, so a LAST_SEEN means it was used.
    const seen = matched.filter((a) => a.LAST_SEEN);
    const lastSeen = seen.reduce<string | null>(
      (max, a) => (a.LAST_SEEN && (!max || a.LAST_SEEN > max) ? a.LAST_SEEN : max),
      null,
    );
    const daysSinceSeen = lastSeen ? Math.floor((Date.now() - new Date(lastSeen).getTime()) / 86_400_000) : null;
    const status: EntryStatus = !seen.length
      ? 'never_seen'
      : (daysSinceSeen ?? Infinity) >= days
        ? 'unused'
        : 'active';
    const address = entry.split('/')[0];
    const saasRules = saas
      .filter((r) => entryMatches(r.cidr, address) || (entry.includes('/') && entryMatches(entry, r.cidr.split('/')[0])))
      .map((r) => r.rule);
    return {
      entry,
      status,
      matchedIps: matched.length,
      lastSeen,
      daysSinceSeen,
      requests30d: matched.reduce((n, a) => n + Number(a.REQUESTS_30D ?? 0), 0),
      saasRules: [...new Set(saasRules)],
      internal: isInternal(entry),
    };
  });
}

/** Activity from IPs that the current allow-list does not cover, within the window. */
export function seenNotAllowed(entries: string[], activity: Activity[], days: number): Activity[] {
  return activity
    .filter((a) => (a.DAYS_SINCE_SEEN ?? Infinity) < days)
    .filter((a) => !entries.some((e) => entryMatches(e, a.CLIENT_IP)))
    .sort((x, y) => Number(y.REQUESTS_30D) - Number(x.REQUESTS_30D));
}

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`;
const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * Review-only draft. It creates a candidate policy with the kept entries and evaluates it.
 * Activation is commented out so nothing changes until the reviewer chooses to.
 */
export function buildPolicyScript(opts: {
  policy: string;
  kept: string[];
  removed: EntryReport[];
  days: number;
  generatedAt: string;
  account: string;
}): string {
  const candidate = `${opts.policy}_CANDIDATE`;
  const lines: string[] = [
    '-- ============================================================================',
    '-- Network allow-list review (REVIEW BEFORE RUNNING — nothing was executed)',
    `-- Generated ${opts.generatedAt} UTC for ${opts.account}`,
    `-- Live policy: ${opts.policy}. Entries removed: ${opts.removed.length}. Entries kept: ${opts.kept.length}.`,
    `-- Basis: activity over the last ${opts.days} days (LOGIN_HISTORY and INGRESS_NETWORK_ACCESS_HISTORY).`,
    '-- ============================================================================',
    '',
    'USE ROLE SECURITYADMIN;',
    '',
  ];
  if (!opts.kept.length) {
    lines.push('-- WARNING: no entries would remain. An empty allow-list blocks every public IPv4 address.', '');
  }
  const internal = opts.removed.filter((r) => r.internal);
  if (internal.length) {
    lines.push(
      '-- WARNING: removed entries in private or placeholder ranges. Confirm they are not VPN or infrastructure egress:',
      ...internal.map((r) => `--   ${r.entry}`),
      '',
    );
  }
  const saas = opts.removed.filter((r) => r.saasRules.length);
  if (saas.length) {
    lines.push(
      '-- Covered by Snowflake SaaS network rules (auto-updated; prefer these over static IPs):',
      ...saas.map((r) => `--   ${r.entry} -> ${r.saasRules.map((x) => `SNOWFLAKE.NETWORK_SECURITY.${x}`).join(', ')}`),
      '',
    );
  }
  if (opts.removed.length) {
    lines.push(
      '-- Removed (not seen in the window):',
      ...opts.removed.map(
        (r) =>
          `--   ${r.entry}  status=${r.status}  last_seen=${r.lastSeen ?? 'never'}  requests_${opts.days}d=${r.requests30d}`,
      ),
      '',
    );
  }
  lines.push(
    '-- 1. Candidate policy with the kept entries (new object; the live policy is unchanged).',
    `CREATE OR REPLACE NETWORK POLICY ${quote(candidate)}`,
    `  ALLOWED_IP_LIST = (${opts.kept.map(sqlString).join(', ')});`,
    '',
    '-- 2. Simulate which addresses the candidate would allow or block.',
    `CALL SNOWFLAKE.NETWORK_SECURITY.EVALUATE_CANDIDATE_NETWORK_POLICY(POLICY_NAME => ${sqlString(candidate)});`,
    '',
    '-- 3. Only after reviewing step 2. Activation replaces the live account policy.',
    `-- ALTER ACCOUNT SET NETWORK_POLICY = ${quote(candidate)};`,
    `-- Rollback: ALTER ACCOUNT SET NETWORK_POLICY = ${quote(opts.policy)};`,
  );
  return lines.join('\n');
}
