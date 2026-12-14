import { SCHEMA } from '@/lib/api';
import { parseAllowList, type Activity } from '@/lib/policy-logic';
import { parseRange } from '@/lib/cidr';
import { snowflake } from '@/lib/snowflake';
import { quoteIdent } from '@/lib/run-as';

/** Server-only loaders. The account policy is read live, so recommendations never rely on a stale copy. */

const field = (row: Record<string, unknown> | undefined, name: string): unknown => {
  if (!row) return undefined;
  const key = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
  return key ? row[key] : undefined;
};

export type CurrentPolicy = { name: string | null; entries: string[]; networkRules: string | null };

export async function currentPolicy(): Promise<CurrentPolicy> {
  const param = await snowflake.query<Record<string, unknown>>(`SHOW PARAMETERS LIKE 'NETWORK_POLICY' IN ACCOUNT`);
  const name = String(field(param.rows[0], 'value') ?? '').trim();
  if (!name) return { name: null, entries: [], networkRules: null };
  const desc = await snowflake.query<Record<string, unknown>>(`DESCRIBE NETWORK POLICY ${quoteIdent(name)}`);
  const prop = (p: string) => String(field(desc.rows.find((r) => String(field(r, 'name')).toUpperCase() === p), 'value') ?? '');
  const rules = prop('ALLOWED_NETWORK_RULE_LIST');
  return {
    name,
    entries: parseAllowList(prop('ALLOWED_IP_LIST')),
    networkRules: rules && rules !== '[]' ? rules : null,
  };
}

/**
 * Every IP. The SDK returns at most 1,000 rows per query by default, so read the table in pages;
 * otherwise an allow-list entry could be judged against partial activity.
 */
export async function loadActivity(): Promise<Activity[]> {
  const out: Activity[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { rows } = await snowflake.query<Record<string, unknown>>(
      `SELECT CLIENT_IP, LAST_SEEN, DAYS_SINCE_SEEN, LOGINS_LOOKBACK, REQUESTS_30D
       FROM ${SCHEMA}.IP_ACTIVITY ORDER BY CLIENT_IP LIMIT 1000 OFFSET ?`,
      { binds: [offset] },
    );
    for (const r of rows) {
      out.push({
        CLIENT_IP: String(r.CLIENT_IP),
        LAST_SEEN: r.LAST_SEEN ? String(r.LAST_SEEN) : null,
        DAYS_SINCE_SEEN: r.DAYS_SINCE_SEEN === null || r.DAYS_SINCE_SEEN === undefined ? null : Number(r.DAYS_SINCE_SEEN),
        LOGINS_LOOKBACK: Number(r.LOGINS_LOOKBACK ?? 0),
        REQUESTS_30D: Number(r.REQUESTS_30D ?? 0),
      });
    }
    if (rows.length < 1000) return out;
  }
}

/** Snowflake-managed SaaS network rules as flat CIDR entries, for coverage checks. */
export async function loadSaasRules(): Promise<{ rule: string; cidr: string }[]> {
  const { rows } = await snowflake.query<Record<string, unknown>>(
    `SELECT name, value_list FROM SNOWFLAKE.ACCOUNT_USAGE.NETWORK_RULES
     WHERE database = 'SNOWFLAKE' AND schema = 'NETWORK_SECURITY' AND deleted IS NULL`,
  );
  return rows.flatMap((r) =>
    String(r.VALUE_LIST ?? r.value_list ?? '')
      .split(',')
      .map((c) => c.trim())
      .filter((c) => c && parseRange(c))
      .map((cidr) => ({ rule: String(r.NAME ?? r.name), cidr })),
  );
}
