import { errorResponse, SCHEMA } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

/** Rebuild the entitlement/usage tables now instead of waiting for the daily task (~3 min). */
export async function POST() {
  try {
    const { rows } = await snowflake.query<{ RESULT: string }>(
      `CALL ${SCHEMA}.REFRESH_ENTITLEMENT_USAGE()`,
    );
    return Response.json({ ok: true, result: Object.values(rows[0] ?? {})[0] ?? null });
  } catch (e) {
    return errorResponse('refresh', e);
  }
}
