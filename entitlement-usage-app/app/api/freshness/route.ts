import { errorResponse, SCHEMA } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

/** How far each source reaches, whether the live gap fill was complete, and the last rebuild. */
export async function GET() {
  try {
    const [{ rows }, log] = await Promise.all([
      snowflake.query(
        `SELECT SOURCE, ACCOUNT_USAGE_NEWEST, LIVE_NEWEST, LIVE_ROWS, TRUNCATED, COVERAGE, ERROR
         FROM ${SCHEMA}.SOURCE_FRESHNESS
         ORDER BY CASE SOURCE WHEN 'QUERY_HISTORY' THEN 1 WHEN 'LOGIN_HISTORY' THEN 2 WHEN 'ACCESS_HISTORY' THEN 3 ELSE 4 END`,
      ),
      snowflake.query(`SELECT MAX(REFRESHED_AT) AS REFRESHED_AT FROM ${SCHEMA}.REFRESH_LOG`),
    ]);
    return Response.json({ rows, refreshedAt: log.rows[0]?.REFRESHED_AT ?? null });
  } catch (e) {
    return errorResponse('freshness', e);
  }
}
