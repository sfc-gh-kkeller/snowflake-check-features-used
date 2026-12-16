import { candidateColumn, errorResponse, inferredColumn, MEASURED, pendingPredicate, SCHEMA, unusedPredicate, userTypeFilter } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';
import { parseWindow, usesColumn } from '@/lib/windows';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const window = parseWindow(url.searchParams.get('window'));
  const managed = url.searchParams.get('managed') === '1';
  const col = usesColumn(window);
  const filter = userTypeFilter(managed);

  try {
    const [categories, headline] = await Promise.all([
      snowflake.query(
        `SELECT e.CATEGORY,
                COUNT(*) AS TOTAL,
                COUNT_IF(e.CONFIDENCE = 'NONE' AND NOT e.${inferredColumn(window)}) AS UNVERIFIABLE,
                COUNT_IF(e.CONFIDENCE = 'NONE' AND e.${inferredColumn(window)}) AS INFERRED,
                COUNT_IF(e.CONFIDENCE <> 'NONE' AND e.${col} > 0) AS USED,
                COUNT_IF(e.CONFIDENCE <> 'NONE' AND ${unusedPredicate(col, 'e')}) AS UNUSED,
                COUNT_IF(e.CONFIDENCE <> 'NONE' AND ${pendingPredicate(col, 'e')}) AS PENDING,
                COUNT(DISTINCT e.USER_NAME) AS HOLDERS
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE e
         JOIN ${SCHEMA}.USERS u ON u.USER_NAME = e.USER_NAME
         WHERE ${filter}
         GROUP BY 1
         ORDER BY CASE e.CATEGORY WHEN 'DATA ACCESS' THEN 1 WHEN 'FEATURE' THEN 2 WHEN 'CONTAINER' THEN 3 ELSE 4 END`,
      ),
      snowflake.query(
        `WITH m AS (
           SELECT COUNT_IF(${MEASURED}) AS MEASURED,
                  COUNT_IF(e.CONFIDENCE = 'NONE' AND e.${inferredColumn(window)} AND e.CATEGORY IN ('FEATURE', 'DATA ACCESS')) AS INFERRED_UNUSED,
                  COUNT_IF(e.CONFIDENCE = 'NONE' AND NOT e.${inferredColumn(window)} AND e.${candidateColumn(window)} AND e.CATEGORY IN ('FEATURE', 'DATA ACCESS')) AS CANDIDATE_UNUSED,
                  COUNT_IF(${MEASURED} AND ${unusedPredicate(col, 'e')}) AS UNUSED,
                  COUNT_IF(${MEASURED} AND ${pendingPredicate(col, 'e')}) AS PENDING_UNUSED,
                  COUNT(DISTINCT IFF(${MEASURED} AND ${unusedPredicate(col, 'e')}, e.USER_NAME, NULL)) AS USERS_WITH_UNUSED
           FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE e
           JOIN ${SCHEMA}.USERS u ON u.USER_NAME = e.USER_NAME
           WHERE ${filter}
         ),
         r AS (
           SELECT COUNT(*) AS ROLE_GRANTS,
                  COUNT_IF(COALESCE(r.LAST_NEEDED_DATE, '1900-01-01'::DATE) < CURRENT_DATE - ?) AS STALE_ROLE_GRANTS
           FROM ${SCHEMA}.USER_ROLE_USAGE r
           JOIN ${SCHEMA}.USERS u ON u.USER_NAME = r.USER_NAME
           WHERE r.ROLE_NAME <> 'PUBLIC' AND ${filter}
         ),
         a AS (
           SELECT COUNT(*) AS USERS, COUNT_IF(u.DISABLED::BOOLEAN) AS DISABLED_USERS,
                  COUNT_IF(u.LAST_SUCCESS_LOGIN >= DATEADD(DAY, -${window}, CURRENT_TIMESTAMP())) AS ACTIVE_USERS
           FROM ${SCHEMA}.USERS u WHERE ${filter}
         )
         SELECT m.*, r.*, a.*,
                (SELECT MAX(REFRESHED_AT) FROM ${SCHEMA}.REFRESH_LOG) AS REFRESHED_AT,
                (SELECT MAX(LOOKBACK_DAYS) FROM ${SCHEMA}.REFRESH_LOG) AS LOOKBACK_DAYS,
                CURRENT_ORGANIZATION_NAME() || '-' || CURRENT_ACCOUNT_NAME() AS ACCOUNT
         FROM m, r, a`,
        { binds: [window] },
      ),
    ]);
    return Response.json({ window, categories: categories.rows, headline: headline.rows[0] ?? null });
  } catch (e) {
    return errorResponse('summary', e);
  }
}
