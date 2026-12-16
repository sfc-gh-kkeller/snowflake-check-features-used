import { candidateColumn, errorResponse, inferredColumn, pendingPredicate, SCHEMA, unusedPredicate } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';
import { parseWindow, usesColumn } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

const CATEGORY_FILTERS: Record<string, string> = {
  actionable: `CATEGORY IN ('FEATURE', 'DATA ACCESS', 'CONTAINER')`,
  feature: `CATEGORY = 'FEATURE'`,
  data: `CATEGORY = 'DATA ACCESS'`,
  container: `CATEGORY = 'CONTAINER'`,
  ownership: `CATEGORY = 'OWNERSHIP'`,
  all: 'TRUE',
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const name = url.searchParams.get('name') ?? '';
  const window = parseWindow(url.searchParams.get('window'));
  const col = usesColumn(window);
  const category = CATEGORY_FILTERS[url.searchParams.get('category') ?? ''] ?? CATEGORY_FILTERS.actionable;
  const status = url.searchParams.get('status') ?? 'unused';
  const statusFilter =
    status === 'used' ? `${col} > 0`
    : status === 'unverifiable' ? `CONFIDENCE = 'NONE'`
    : status === 'pending' ? `CONFIDENCE <> 'NONE' AND ${pendingPredicate(col)}`
    : status === 'all' ? 'TRUE'
    : `${unusedPredicate(col)} AND CONFIDENCE <> 'NONE'`;
  const page = Math.max(0, Math.min(1000, Number(url.searchParams.get('page')) || 0));

  if (!name) return Response.json({ error: 'Missing user name.' }, { status: 400 });

  try {
    const [profile, roles, counts, entitlements] = await Promise.all([
      snowflake.query(`SELECT * FROM ${SCHEMA}.USERS WHERE USER_NAME = ?`, { binds: [name] }),
      snowflake.query(
        `SELECT ROLE_NAME, GRANTED_AT, GRANTED_BY, PRIVILEGES_TOTAL, PRIVILEGES_EXCLUSIVE, EXCLUSIVE_UNVERIFIABLE,
                LAST_PRIMARY_USE, PRIMARY_QUERIES_30D, LAST_EXCLUSIVE_USE, LAST_NEEDED_DATE,
                COALESCE(LAST_NEEDED_DATE, '1900-01-01'::DATE) < CURRENT_DATE - ? AS STALE
         FROM ${SCHEMA}.USER_ROLE_USAGE WHERE USER_NAME = ?
         ORDER BY STALE DESC, PRIVILEGES_EXCLUSIVE DESC, ROLE_NAME`,
        { binds: [window, name] },
      ),
      snowflake.query(
        `SELECT CATEGORY,
                COUNT(*) AS TOTAL,
                COUNT_IF(CONFIDENCE <> 'NONE' AND ${col} > 0) AS USED,
                COUNT_IF(CONFIDENCE <> 'NONE' AND ${unusedPredicate(col)}) AS UNUSED,
                COUNT_IF(CONFIDENCE <> 'NONE' AND ${pendingPredicate(col)}) AS PENDING,
                COUNT_IF(CONFIDENCE = 'NONE' AND NOT ${inferredColumn(window)}) AS UNVERIFIABLE,
                COUNT_IF(CONFIDENCE = 'NONE' AND ${inferredColumn(window)}) AS INFERRED
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE WHERE USER_NAME = ? GROUP BY 1`,
        { binds: [name] },
      ),
      snowflake.query(
        `SELECT ENTITLEMENT_ID::VARCHAR AS ENTITLEMENT_ID, PRIVILEGE, GRANTED_ON, OBJECT_FQN, RAW_NAME, CATEGORY,
                FEATURE_NAME, CONFIDENCE, EVIDENCE_METHOD,
                CASE
                  WHEN CONFIDENCE <> 'NONE' AND ${pendingPredicate(col)} THEN 'PENDING'
                  WHEN CONFIDENCE <> 'NONE' THEN CONFIDENCE
                  WHEN ${inferredColumn(window)} THEN 'INFERRED'
                  WHEN ${candidateColumn(window)} THEN 'CANDIDATE'
                  ELSE 'NONE'
                END AS SIGNAL,
                ARRAY_TO_STRING(GRANTING_ROLES, ', ') AS GRANTING_ROLES,
                ARRAY_TO_STRING(VIA_DIRECT_ROLES, ', ') AS VIA_DIRECT_ROLES,
                EXAMPLE_PATH, LAST_USED_DATE, ${col} AS USES_WINDOW, USES_LOOKBACK,
                COUNT(*) OVER () AS TOTAL_ROWS
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE
         WHERE USER_NAME = ? AND ${category} AND ${statusFilter}
         ORDER BY (${col} = 0) DESC, CATEGORY, FEATURE_NAME, OBJECT_FQN
         LIMIT ${PAGE_SIZE} OFFSET ?`,
        { binds: [name, page * PAGE_SIZE] },
      ),
    ]);
    if (!profile.rows.length) return Response.json({ error: 'User not found.' }, { status: 404 });
    return Response.json({
      window,
      page,
      pageSize: PAGE_SIZE,
      profile: profile.rows[0],
      roles: roles.rows,
      counts: counts.rows,
      entitlements: entitlements.rows,
      total: Number(entitlements.rows[0]?.TOTAL_ROWS ?? 0),
    });
  } catch (e) {
    return errorResponse('user', e);
  }
}
