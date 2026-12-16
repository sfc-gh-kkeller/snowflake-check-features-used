import { errorResponse, SCHEMA } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const TASK = 'REFRESH_ENTITLEMENT_USAGE_HOURLY';

async function lastRebuild(): Promise<string | null> {
  const { rows } = await snowflake.query<{ REFRESHED_AT: string | null }>(
    `SELECT MAX(REFRESHED_AT) AS REFRESHED_AT FROM ${SCHEMA}.REFRESH_LOG`,
  );
  return rows[0]?.REFRESHED_AT ?? null;
}

/** Status of the most recent run of the rebuild task, and when the tables were last rebuilt. */
export async function GET() {
  try {
    const [refreshedAt, runs] = await Promise.all([
      lastRebuild(),
      snowflake.query(
        `SELECT STATE, ERROR_MESSAGE, SCHEDULED_TIME, COMPLETED_TIME
         FROM TABLE(SECURITY_AUDIT.INFORMATION_SCHEMA.TASK_HISTORY(TASK_NAME => '${TASK}', RESULT_LIMIT => 10))
         WHERE STATE <> 'SCHEDULED'
         ORDER BY SCHEDULED_TIME DESC
         LIMIT 1`,
      ),
    ]);
    return Response.json({ refreshedAt, run: runs.rows[0] ?? null });
  } catch (e) {
    return errorResponse('refresh-status', e);
  }
}

/**
 * Start a rebuild now. Runs the hourly task rather than the procedure, because only the task
 * can call the INFORMATION_SCHEMA table functions that fill the ACCOUNT_USAGE latency gap.
 * Returns the server start time so the browser can poll GET until this run finishes.
 */
export async function POST() {
  try {
    const previousRefreshedAt = await lastRebuild();
    const now = await snowflake.query<{ NOW: string }>(`SELECT CURRENT_TIMESTAMP()::VARCHAR AS NOW`);
    await snowflake.query(`EXECUTE TASK ${SCHEMA}.${TASK}`);
    return Response.json({ started: true, startedAt: now.rows[0]?.NOW ?? new Date().toISOString(), previousRefreshedAt });
  } catch (e) {
    return errorResponse('refresh', e);
  }
}
