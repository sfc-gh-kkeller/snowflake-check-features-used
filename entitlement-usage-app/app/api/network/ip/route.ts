import { errorResponse, SCHEMA } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

/** Users who connected from one IP, with the auth methods and clients they used. */
export async function GET(request: Request) {
  const ip = (new URL(request.url).searchParams.get('ip') ?? '').trim();
  if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return Response.json({ error: 'Invalid IP address.' }, { status: 400 });
  try {
    const { rows } = await snowflake.query(
      `SELECT USER_NAME, FIRST_SEEN, LAST_SEEN, LOGINS_30D, LOGINS_LOOKBACK, FAILURES_LOOKBACK, AUTH_FACTORS, CLIENT_TYPES
       FROM ${SCHEMA}.IP_USER_PROFILE WHERE CLIENT_IP = ? ORDER BY LAST_SEEN DESC LIMIT 200`,
      { binds: [ip] },
    );
    return Response.json({ ip, rows });
  } catch (e) {
    return errorResponse('network-ip', e);
  }
}
