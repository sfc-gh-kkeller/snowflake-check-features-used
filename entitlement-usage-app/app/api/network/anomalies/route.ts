import { errorResponse, SCHEMA } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'];

export async function GET(request: Request) {
  const severity = (new URL(request.url).searchParams.get('severity') ?? '').toUpperCase();
  const filter = SEVERITIES.includes(severity) ? severity : null;
  try {
    const [events, counts] = await Promise.all([
      snowflake.query(
        `SELECT RULE_NAME, SEVERITY, USER_NAME, CLIENT_IP, EVENT_AT, DETAIL
         FROM ${SCHEMA}.NETWORK_ANOMALIES
         WHERE (? IS NULL OR SEVERITY = ?)
         ORDER BY IFF(SEVERITY = 'HIGH', 0, IFF(SEVERITY = 'MEDIUM', 1, 2)), EVENT_AT DESC
         LIMIT 300`,
        { binds: [filter, filter] },
      ),
      snowflake.query(
        `SELECT RULE_NAME, SEVERITY, COUNT(*) AS EVENTS, COUNT(DISTINCT CLIENT_IP) AS IPS
         FROM ${SCHEMA}.NETWORK_ANOMALIES GROUP BY 1, 2 ORDER BY 2, 1`,
      ),
    ]);
    return Response.json({ severity: filter, events: events.rows, counts: counts.rows });
  } catch (e) {
    return errorResponse('network-anomalies', e);
  }
}
