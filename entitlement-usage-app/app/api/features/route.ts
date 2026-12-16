import { errorResponse, SCHEMA, unusedPredicate, userTypeFilter } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';
import { parseWindow, usesColumn } from '@/lib/windows';

export const dynamic = 'force-dynamic';

/**
 * Without `feature`: one row per feature (or data-access kind) with holders vs. users.
 * With `feature`:   the holders of that feature and whether each used it.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const window = parseWindow(url.searchParams.get('window'));
  const managed = url.searchParams.get('managed') === '1';
  const col = usesColumn(window);
  const feature = url.searchParams.get('feature');
  const search = (url.searchParams.get('q') ?? '').trim().slice(0, 100);

  try {
    if (feature) {
      const { rows } = await snowflake.query(
        `SELECT e.USER_NAME, u.USER_TYPE, u.DISABLED,
                COUNT(*) AS ENTITLEMENTS,
                COUNT_IF(e.${col} > 0) AS USED_ENTITLEMENTS,
                SUM(e.${col}) AS USES_WINDOW,
                MAX(e.LAST_USED_DATE) AS LAST_USED,
                LISTAGG(DISTINCT ARRAY_TO_STRING(e.VIA_DIRECT_ROLES, ', '), ' | ') AS VIA_ROLES
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE e
         JOIN ${SCHEMA}.USERS u ON u.USER_NAME = e.USER_NAME
         WHERE e.FEATURE_NAME = ? AND e.CATEGORY <> 'OWNERSHIP' AND ${userTypeFilter(managed)}
         GROUP BY 1, 2, 3
         ORDER BY USES_WINDOW ASC, LAST_USED ASC NULLS FIRST, e.USER_NAME
         LIMIT 500`,
        { binds: [feature] },
      );
      return Response.json({ window, feature, rows });
    }

    const { rows } = await snowflake.query(
      `SELECT e.FEATURE_NAME, e.CATEGORY, MAX(e.CONFIDENCE) AS CONFIDENCE,
              COUNT(DISTINCT e.USER_NAME) AS HOLDERS,
              COUNT(DISTINCT IFF(e.${col} > 0, e.USER_NAME, NULL)) AS USERS_USED,
              COUNT(*) AS ENTITLEMENTS,
              COUNT_IF(${unusedPredicate(col, 'e')}) AS ENTITLEMENTS_UNUSED,
              MAX(e.LAST_USED_DATE) AS LAST_USED
       FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE e
       JOIN ${SCHEMA}.USERS u ON u.USER_NAME = e.USER_NAME
       WHERE e.CATEGORY IN ('FEATURE', 'DATA ACCESS', 'CONTAINER') AND ${userTypeFilter(managed)}
         AND (? = '' OR e.FEATURE_NAME ILIKE ?)
       GROUP BY 1, 2
       ORDER BY (MAX(e.CONFIDENCE) = 'NONE'),
                (COUNT(DISTINCT e.USER_NAME) - COUNT(DISTINCT IFF(e.${col} > 0, e.USER_NAME, NULL))) DESC, 1
       LIMIT 300`,
      { binds: [search, `%${search}%`] },
    );
    return Response.json({ window, rows });
  } catch (e) {
    return errorResponse('features', e);
  }
}
