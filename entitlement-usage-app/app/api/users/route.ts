import { errorResponse, MEASURED, SCHEMA, unusedPredicate, userTypeFilter } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';
import { parseWindow, usesColumn } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

const SORTS: Record<string, string> = {
  unused: 'UNUSED DESC, USER_NAME',
  share: 'DIV0(UNUSED, MEASURED) DESC, UNUSED DESC, USER_NAME',
  stale: 'STALE_ROLES DESC, UNUSED DESC, USER_NAME',
  name: 'USER_NAME',
  login: 'LAST_SUCCESS_LOGIN ASC NULLS FIRST, USER_NAME',
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const window = parseWindow(url.searchParams.get('window'));
  const managed = url.searchParams.get('managed') === '1';
  const search = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const sort = SORTS[url.searchParams.get('sort') ?? ''] ?? SORTS.unused;
  const page = Math.max(0, Math.min(1000, Number(url.searchParams.get('page')) || 0));
  const col = usesColumn(window);

  try {
    const { rows } = await snowflake.query(
      `WITH e AS (
         SELECT USER_NAME,
                COUNT(*) AS ENTITLEMENTS,
                COUNT_IF(${MEASURED}) AS MEASURED,
                COUNT_IF(${MEASURED} AND ${unusedPredicate(col)}) AS UNUSED,
                COUNT_IF(CATEGORY = 'DATA ACCESS' AND CONFIDENCE <> 'NONE') AS DATA_TOTAL,
                COUNT_IF(CATEGORY = 'DATA ACCESS' AND CONFIDENCE <> 'NONE' AND ${unusedPredicate(col)}) AS DATA_UNUSED,
                COUNT_IF(CATEGORY = 'FEATURE' AND CONFIDENCE <> 'NONE') AS FEATURE_TOTAL,
                COUNT_IF(CATEGORY = 'FEATURE' AND CONFIDENCE <> 'NONE' AND ${unusedPredicate(col)}) AS FEATURE_UNUSED,
                MAX(LAST_USED_DATE) AS LAST_USED
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE GROUP BY 1
       ),
       r AS (
         SELECT USER_NAME,
                COUNT_IF(ROLE_NAME <> 'PUBLIC') AS ROLES,
                COUNT_IF(ROLE_NAME <> 'PUBLIC' AND COALESCE(LAST_NEEDED_DATE, '1900-01-01'::DATE) < CURRENT_DATE - ?) AS STALE_ROLES,
                LISTAGG(IFF(ROLE_NAME <> 'PUBLIC', ROLE_NAME, NULL), ', ') WITHIN GROUP (ORDER BY ROLE_NAME) AS ROLE_LIST
         FROM ${SCHEMA}.USER_ROLE_USAGE GROUP BY 1
       ),
       j AS (
         SELECT u.USER_NAME, u.USER_TYPE, u.DISABLED, u.LAST_SUCCESS_LOGIN, u.DEFAULT_ROLE,
                COALESCE(e.ENTITLEMENTS, 0) AS ENTITLEMENTS, COALESCE(e.MEASURED, 0) AS MEASURED,
                COALESCE(e.UNUSED, 0) AS UNUSED,
                COALESCE(e.DATA_TOTAL, 0) AS DATA_TOTAL, COALESCE(e.DATA_UNUSED, 0) AS DATA_UNUSED,
                COALESCE(e.FEATURE_TOTAL, 0) AS FEATURE_TOTAL, COALESCE(e.FEATURE_UNUSED, 0) AS FEATURE_UNUSED,
                e.LAST_USED, COALESCE(r.ROLES, 0) AS ROLES, COALESCE(r.STALE_ROLES, 0) AS STALE_ROLES, r.ROLE_LIST
         FROM ${SCHEMA}.USERS u
         LEFT JOIN e ON e.USER_NAME = u.USER_NAME
         LEFT JOIN r ON r.USER_NAME = u.USER_NAME
         WHERE ${userTypeFilter(managed)}
           AND (? = '' OR u.USER_NAME ILIKE ? OR u.EMAIL ILIKE ? OR u.LOGIN_NAME ILIKE ?)
       )
       SELECT j.*, COUNT(*) OVER () AS TOTAL_ROWS
       FROM j
       ORDER BY ${sort}
       LIMIT ${PAGE_SIZE} OFFSET ?`,
      {
        binds: [window, search, `%${search}%`, `%${search}%`, `%${search}%`, page * PAGE_SIZE],
      },
    );
    return Response.json({ window, page, pageSize: PAGE_SIZE, total: Number(rows[0]?.TOTAL_ROWS ?? 0), rows });
  } catch (e) {
    return errorResponse('users', e);
  }
}
