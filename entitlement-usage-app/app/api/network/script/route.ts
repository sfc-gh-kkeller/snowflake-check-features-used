import { errorResponse } from '@/lib/api';
import { classifyEntries, buildPolicyScript } from '@/lib/policy-logic';
import { currentPolicy, loadActivity, loadSaasRules } from '@/lib/network';
import { snowflake } from '@/lib/snowflake';
import { parseWindow } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const MAX_REMOVE = 500;

/** Draft only. Removals are checked against the live allow-list, so the request cannot invent entries. */
export async function POST(request: Request) {
  let body: { days?: number; remove?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const days = parseWindow(String(body.days ?? ''));
  const requested = Array.isArray(body.remove) ? body.remove.map(String).slice(0, MAX_REMOVE) : [];
  try {
    const [policy, activity, saas] = await Promise.all([currentPolicy(), loadActivity(), loadSaasRules()]);
    if (!policy.name) return Response.json({ error: 'No account network policy is active.' }, { status: 400 });
    const live = new Set(policy.entries);
    const removeSet = new Set(requested.filter((e) => live.has(e)));
    const kept = policy.entries.filter((e) => !removeSet.has(e));
    const removed = classifyEntries([...removeSet], activity, days, saas);
    const meta = await snowflake.query<{ ACCOUNT: string; NOW: string }>(
      `SELECT CURRENT_ORGANIZATION_NAME() || '-' || CURRENT_ACCOUNT_NAME() AS ACCOUNT,
              TO_CHAR(CONVERT_TIMEZONE('UTC', CURRENT_TIMESTAMP()), 'YYYY-MM-DD HH24:MI') AS NOW`,
    );
    const script = buildPolicyScript({
      policy: policy.name,
      kept,
      removed,
      days,
      generatedAt: meta.rows[0]?.NOW ?? new Date().toISOString(),
      account: meta.rows[0]?.ACCOUNT ?? 'this account',
    });
    return Response.json({ script, removed: removed.length, kept: kept.length });
  } catch (e) {
    return errorResponse('network-script', e);
  }
}
