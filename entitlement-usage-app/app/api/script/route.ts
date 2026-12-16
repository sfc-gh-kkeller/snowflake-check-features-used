import { errorResponse, SCHEMA } from '@/lib/api';
import { buildScript, type RoleGrantItem, type RolePrivilegeItem } from '@/lib/revoke';
import { snowflake } from '@/lib/snowflake';
import { parseWindow, usesColumn } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const MAX_ITEMS = 300;

type PrivRef = { roleKey: string; privilege: string; grantedOn: string; objectFqn: string | null };
type Body = {
  window?: number;
  roleGrants?: { user: string; role: string }[];
  rolePrivileges?: PrivRef[];
  /** User entitlements: expanded to the roles that grant them, excluding that user from "still used by". */
  entitlementIds?: string[];
};

const str = (v: unknown) => (typeof v === 'string' ? v : null);
const placeholders = (n: number, width: number) =>
  Array.from({ length: n }, () => `(${Array(width).fill('?').join(', ')})`).join(', ');

/** Build a review-only REVOKE script. Never executes anything. */
export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const window = parseWindow(String(body.window ?? ''));
  const col = usesColumn(window);
  const roleGrantRefs = (body.roleGrants ?? []).filter((g) => str(g?.user) && str(g?.role)).slice(0, MAX_ITEMS);
  const entitlementIds = (body.entitlementIds ?? []).filter((id) => /^-?\d+$/.test(String(id))).slice(0, MAX_ITEMS);
  const privRefs: (PrivRef & { excludeUser: string })[] = (body.rolePrivileges ?? [])
    .filter((p) => str(p?.roleKey) && str(p?.privilege) && str(p?.grantedOn))
    .slice(0, MAX_ITEMS)
    .map((p) => ({ ...p, objectFqn: str(p.objectFqn), excludeUser: '' }));

  try {
    const items: (RoleGrantItem | RolePrivilegeItem)[] = [];

    if (roleGrantRefs.length) {
      const { rows } = await snowflake.query<Record<string, string | null>>(
        `WITH req(U, R) AS (SELECT COLUMN1, COLUMN2 FROM VALUES ${placeholders(roleGrantRefs.length, 2)})
         SELECT r.USER_NAME, r.ROLE_NAME, r.LAST_NEEDED_DATE, r.PRIVILEGES_EXCLUSIVE,
                IFF(g.USER_NAME IS NULL, 0, 1) AS PENDING
         FROM req JOIN ${SCHEMA}.USER_ROLE_USAGE r ON r.USER_NAME = req.U AND r.ROLE_NAME = req.R
         LEFT JOIN ${SCHEMA}.GAP_ACTIVE_USERS g ON g.USER_NAME = r.USER_NAME
         ORDER BY 1, 2`,
        { binds: roleGrantRefs.flatMap((g) => [g.user, g.role]) },
      );
      for (const r of rows) {
        items.push({
          kind: 'role_grant',
          user: r.USER_NAME as string,
          role: r.ROLE_NAME as string,
          lastNeeded: r.LAST_NEEDED_DATE,
          exclusivePrivileges: Number(r.PRIVILEGES_EXCLUSIVE ?? 0),
          pending: Number(r.PENDING ?? 0) > 0,
        });
      }
    }

    if (entitlementIds.length) {
      const { rows } = await snowflake.query<Record<string, string | null>>(
        `SELECT e.USER_NAME, f.value::VARCHAR AS ROLE_KEY, e.PRIVILEGE, e.GRANTED_ON, e.OBJECT_FQN
         FROM ${SCHEMA}.USER_ENTITLEMENT_USAGE e, LATERAL FLATTEN(e.GRANTING_ROLES) f
         WHERE e.ENTITLEMENT_ID IN (${entitlementIds.map(() => '?').join(', ')})`,
        { binds: entitlementIds },
      );
      for (const r of rows) {
        privRefs.push({
          roleKey: r.ROLE_KEY as string,
          privilege: r.PRIVILEGE as string,
          grantedOn: r.GRANTED_ON as string,
          objectFqn: r.OBJECT_FQN,
          excludeUser: r.USER_NAME as string,
        });
      }
    }

    if (privRefs.length) {
      const { rows } = await snowflake.query<Record<string, string | null>>(
        `WITH req(ROLE_KEY, PRIVILEGE, GRANTED_ON, OBJECT_FQN, EXCLUDE_USER) AS (
           SELECT COLUMN1, COLUMN2, COLUMN3, NULLIF(COLUMN4, ''), COLUMN5
           FROM VALUES ${placeholders(privRefs.length, 5)}
         ),
         used AS (
           SELECT req.ROLE_KEY, req.PRIVILEGE, req.GRANTED_ON, req.OBJECT_FQN, req.EXCLUDE_USER,
                  COUNT(DISTINCT u.USER_NAME) AS USED_BY
           FROM req
           JOIN ${SCHEMA}.USER_EFFECTIVE_ROLES er ON er.ROLE_KEY = req.ROLE_KEY
           JOIN ${SCHEMA}.USER_ENTITLEMENT_USAGE u
             ON u.USER_NAME = er.USER_NAME AND u.PRIVILEGE = req.PRIVILEGE AND u.GRANTED_ON = req.GRANTED_ON
            AND EQUAL_NULL(u.OBJECT_FQN, req.OBJECT_FQN)
           WHERE u.${col} > 0 AND u.USER_NAME <> req.EXCLUDE_USER
           GROUP BY 1, 2, 3, 4, 5
         ),
         -- Members (including the requester) active after ACCESS_HISTORY's newest record.
         pend AS (
           SELECT req.ROLE_KEY, req.PRIVILEGE, req.GRANTED_ON, req.OBJECT_FQN, req.EXCLUDE_USER,
                  COUNT(DISTINCT er.USER_NAME) AS PENDING_MEMBERS
           FROM req
           JOIN ${SCHEMA}.USER_EFFECTIVE_ROLES er ON er.ROLE_KEY = req.ROLE_KEY
           JOIN ${SCHEMA}.GAP_ACTIVE_USERS g ON g.USER_NAME = er.USER_NAME
           GROUP BY 1, 2, 3, 4, 5
         )
         SELECT DISTINCT rp.ROLE_KEY, rp.ROLE_TYPE, rp.PRIVILEGE, rp.GRANTED_ON, rp.RAW_NAME,
                rp.TABLE_CATALOG, rp.TABLE_SCHEMA, rp.MEMBER_USERS, rp.LAST_USED_BY_ANY_MEMBER,
                COALESCE(used.USED_BY, 0) AS USED_BY, COALESCE(pend.PENDING_MEMBERS, 0) AS PENDING_MEMBERS
         FROM req
         JOIN ${SCHEMA}.ROLE_PRIVILEGE_USAGE rp
           ON rp.ROLE_KEY = req.ROLE_KEY AND rp.PRIVILEGE = req.PRIVILEGE AND rp.GRANTED_ON = req.GRANTED_ON
          AND EQUAL_NULL(rp.OBJECT_FQN, req.OBJECT_FQN)
         LEFT JOIN used
           ON used.ROLE_KEY = req.ROLE_KEY AND used.PRIVILEGE = req.PRIVILEGE AND used.GRANTED_ON = req.GRANTED_ON
          AND EQUAL_NULL(used.OBJECT_FQN, req.OBJECT_FQN) AND used.EXCLUDE_USER = req.EXCLUDE_USER
         LEFT JOIN pend
           ON pend.ROLE_KEY = req.ROLE_KEY AND pend.PRIVILEGE = req.PRIVILEGE AND pend.GRANTED_ON = req.GRANTED_ON
          AND EQUAL_NULL(pend.OBJECT_FQN, req.OBJECT_FQN) AND pend.EXCLUDE_USER = req.EXCLUDE_USER
         ORDER BY 1, 3, 4, 5`,
        {
          binds: privRefs.flatMap((p) => [p.roleKey, p.privilege, p.grantedOn, p.objectFqn ?? '', p.excludeUser]),
        },
      );
      for (const r of rows) {
        items.push({
          kind: 'role_privilege',
          roleKey: r.ROLE_KEY as string,
          roleType: r.ROLE_TYPE as string,
          privilege: r.PRIVILEGE as string,
          grantedOn: r.GRANTED_ON as string,
          rawName: r.RAW_NAME,
          tableCatalog: r.TABLE_CATALOG,
          tableSchema: r.TABLE_SCHEMA,
          memberUsers: Number(r.MEMBER_USERS ?? 0),
          lastUsedByAnyMember: r.LAST_USED_BY_ANY_MEMBER,
          usedInWindowBy: Number(r.USED_BY ?? 0),
          pendingMembers: Number(r.PENDING_MEMBERS ?? 0),
        });
      }
    }

    const meta = await snowflake.query<{ ACCOUNT: string; NOW: string; CUTOFF: string | null }>(
      `SELECT CURRENT_ORGANIZATION_NAME() || '-' || CURRENT_ACCOUNT_NAME() AS ACCOUNT,
              TO_CHAR(CONVERT_TIMEZONE('UTC', CURRENT_TIMESTAMP()), 'YYYY-MM-DD HH24:MI') AS NOW,
              (SELECT TO_CHAR(CONVERT_TIMEZONE('UTC', MAX(ACCOUNT_USAGE_NEWEST)), 'YYYY-MM-DD HH24:MI') || ' UTC'
               FROM ${SCHEMA}.SOURCE_FRESHNESS WHERE SOURCE = 'ACCESS_HISTORY') AS CUTOFF`,
    );
    const script = buildScript(items, {
      windowDays: window,
      generatedAt: meta.rows[0]?.NOW ?? new Date().toISOString(),
      account: meta.rows[0]?.ACCOUNT,
      objectAccessCutoff: meta.rows[0]?.CUTOFF ?? null,
    });
    return Response.json({ script, statements: items.length });
  } catch (e) {
    return errorResponse('script', e);
  }
}
