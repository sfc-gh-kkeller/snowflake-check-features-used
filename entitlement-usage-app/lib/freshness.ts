/** Pure summary of SOURCE_FRESHNESS rows for display. No Snowflake calls, so it is unit-tested. */

export type FreshnessRow = {
  SOURCE: string;
  ACCOUNT_USAGE_NEWEST: string | null;
  LIVE_NEWEST: string | null;
  LIVE_ROWS: number | string | null;
  TRUNCATED: boolean | string | null;
  COVERAGE: string | null;
  ERROR: string | null;
};

export type FreshnessItem = {
  source: string;
  label: string;
  /** Newest record from either source: the "complete through" time for this feed. */
  through: string | null;
  live: boolean;
  warnings: string[];
};

const LABEL: Record<string, string> = {
  QUERY_HISTORY: 'Queries',
  LOGIN_HISTORY: 'Logins',
  ACCESS_HISTORY: 'Object access',
  INGRESS_NETWORK_ACCESS_HISTORY: 'Ingress requests',
};

const truthy = (v: unknown) => v === true || v === 'true' || v === 'TRUE';
const later = (a: string | null, b: string | null) => (!a ? b : !b ? a : new Date(a) > new Date(b) ? a : b);

export function summarizeFreshness(rows: FreshnessRow[]): FreshnessItem[] {
  return rows.map((r) => {
    const warnings: string[] = [];
    if (r.ERROR) warnings.push('Live gap fill failed; using ACCOUNT_USAGE only.');
    if (truthy(r.TRUNCATED)) warnings.push('Live gap fill hit the 10,000-row limit and was discarded; using ACCOUNT_USAGE only.');
    if (r.COVERAGE?.startsWith('Partial')) warnings.push(`Live gap fill sees fewer users than ACCOUNT_USAGE (${r.COVERAGE.replace(/^Partial:\s*/, '')}).`);
    const live = Number(r.LIVE_ROWS ?? 0) > 0 && !r.ERROR && !truthy(r.TRUNCATED);
    return {
      source: r.SOURCE,
      label: LABEL[r.SOURCE] ?? r.SOURCE,
      through: live ? later(r.ACCOUNT_USAGE_NEWEST, r.LIVE_NEWEST) : r.ACCOUNT_USAGE_NEWEST,
      live,
      warnings,
    };
  });
}

/** The oldest "through" time across feeds: everything is complete up to this point. */
export function completeThrough(items: FreshnessItem[]): string | null {
  return items.reduce<string | null>(
    (min, i) => (!i.through ? min : !min || new Date(i.through) < new Date(min) ? i.through : min),
    null,
  );
}
