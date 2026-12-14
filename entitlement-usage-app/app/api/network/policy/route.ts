import { errorResponse, SCHEMA } from '@/lib/api';
import { classifyEntries, seenNotAllowed } from '@/lib/policy-logic';
import { currentPolicy, loadActivity, loadSaasRules } from '@/lib/network';
import { snowflake } from '@/lib/snowflake';
import { parseWindow } from '@/lib/windows';

export const dynamic = 'force-dynamic';

/** Allow-list entries classified by activity, plus activity from IPs the list does not cover. */
export async function GET(request: Request) {
  const days = parseWindow(new URL(request.url).searchParams.get('days'));
  try {
    const [policy, activity, saas] = await Promise.all([currentPolicy(), loadActivity(), loadSaasRules()]);
    const entries = classifyEntries(policy.entries, activity, days, saas);
    const notAllowed = policy.name ? seenNotAllowed(policy.entries, activity, days).slice(0, 100) : [];
    const { rows: unused } = await snowflake.query<Record<string, unknown>>(
      `SELECT COUNT(*) AS ACTIVE_IPS FROM ${SCHEMA}.IP_ACTIVITY WHERE DAYS_SINCE_SEEN < ?`,
      { binds: [days] },
    );
    return Response.json({
      window: days,
      policy: policy.name,
      networkRules: policy.networkRules,
      entries,
      counts: {
        total: entries.length,
        active: entries.filter((e) => e.status === 'active').length,
        unused: entries.filter((e) => e.status === 'unused').length,
        neverSeen: entries.filter((e) => e.status === 'never_seen').length,
        withSaasCover: entries.filter((e) => e.saasRules.length).length,
        activeIpsInWindow: Number(unused[0]?.ACTIVE_IPS ?? 0),
      },
      notAllowed,
    });
  } catch (e) {
    return errorResponse('network-policy', e);
  }
}
