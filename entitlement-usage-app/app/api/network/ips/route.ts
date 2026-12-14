import { errorResponse, SCHEMA } from '@/lib/api';
import { currentPolicy } from '@/lib/network';
import { snowflake } from '@/lib/snowflake';
import { entryMatches } from '@/lib/cidr';
import { isInternal } from '@/lib/policy-logic';
import { parseWindow } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

/** IPs with activity inside the window, with whether the live allow-list covers them. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const window = parseWindow(url.searchParams.get('window'));
  const search = (url.searchParams.get('q') ?? '').trim().slice(0, 64);
  const page = Math.max(0, Math.min(1000, Number(url.searchParams.get('page')) || 0));
  try {
    const [{ rows }, policy] = await Promise.all([
      snowflake.query<Record<string, unknown>>(
        `SELECT CLIENT_IP, LAST_SEEN, DAYS_SINCE_SEEN, LOGINS_7D, LOGINS_30D, FAILURES_30D, REQUESTS_30D,
                INGRESS_FAILURES_30D, USERS_30D, INGRESS_USERS_30D, CLIENT_TYPES_30D, AUTH_FACTORS_30D,
                COUNT(*) OVER () AS TOTAL_ROWS
         FROM ${SCHEMA}.IP_ACTIVITY
         WHERE DAYS_SINCE_SEEN < ? AND (? = '' OR CLIENT_IP ILIKE ?)
         ORDER BY LAST_SEEN DESC NULLS LAST, CLIENT_IP
         LIMIT ${PAGE_SIZE} OFFSET ?`,
        { binds: [window, search, `%${search}%`, page * PAGE_SIZE] },
      ),
      currentPolicy(),
    ]);
    const enriched = rows.map((r) => ({
      ...r,
      IN_POLICY: policy.name === null ? null : policy.entries.some((e) => entryMatches(e, String(r.CLIENT_IP))),
      INTERNAL: isInternal(String(r.CLIENT_IP)),
    }));
    return Response.json({
      window,
      page,
      pageSize: PAGE_SIZE,
      total: Number(rows[0]?.TOTAL_ROWS ?? 0),
      policy: policy.name,
      rows: enriched,
    });
  } catch (e) {
    return errorResponse('network-ips', e);
  }
}
