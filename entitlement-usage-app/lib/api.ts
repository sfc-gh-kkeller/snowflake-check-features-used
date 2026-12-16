import { isSarError } from '@snowflake/sar-sdk';

/** Schema holding the entitlement/usage tables built by sql/01_setup.sql. */
export const SCHEMA = 'SECURITY_AUDIT.ENTITLEMENT_USAGE';

/** Log the full error server-side and return a plain message to the browser. */
export function errorResponse(context: string, e: unknown): Response {
  console.error(new Date().toISOString(), `[${context}]`, e);
  const code = isSarError(e) ? e.details.errorCode : undefined;
  const message =
    code === '002003'
      ? `The ${SCHEMA} tables are missing or this app's role cannot see them. Run sql/01_setup.sql.`
      : code === '003001'
        ? "The app's role does not have access to the entitlement tables."
        : 'The query failed. Check the app logs for details.';
  return Response.json({ error: message, code }, { status: 500 });
}

/** Shared filter: hide Snowflake-managed service users unless asked. */
export function userTypeFilter(includeManaged: boolean, alias = 'u'): string {
  return includeManaged ? 'TRUE' : `COALESCE(${alias}.USER_TYPE, 'PERSON') <> 'SNOWFLAKE_SERVICE'`;
}

/** Category set counted as "revocable surface": features and data access with a usage signal. */
export const MEASURED = `CATEGORY IN ('FEATURE', 'DATA ACCESS') AND CONFIDENCE <> 'NONE'`;

/**
 * Zero uses that we can trust. A holder active after ACCESS_HISTORY's newest record
 * (GAP_ACTIVE) may have used objects we cannot see yet, so their zero is "pending", not unused.
 */
export function unusedPredicate(col: string, alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `${p}${col} = 0 AND NOT COALESCE(${p}GAP_ACTIVE, FALSE)`;
}

/** Zero uses for a holder who was active during the ACCESS_HISTORY latency gap. */
export function pendingPredicate(col: string, alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return `${p}${col} = 0 AND COALESCE(${p}GAP_ACTIVE, FALSE)`;
}

/** Column in USER_ENTITLEMENT_USAGE flagging a no-signal entitlement inferred unused for a window. */
export function inferredColumn(window: number): string {
  return `INFERRED_UNUSED_${window}D`;
}

/** Direct-only heuristic flag: the granting role was not a session's primary role in the window. Never shown as "unused" without the label. */
export function candidateColumn(window: number): string {
  return `CANDIDATE_UNUSED_${window}D`;
}
