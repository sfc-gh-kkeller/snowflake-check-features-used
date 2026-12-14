import { errorResponse, SCHEMA, userTypeFilter } from '@/lib/api';
import { snowflake } from '@/lib/snowflake';
import { parseWindow } from '@/lib/windows';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

/**
 * view=grants      role grants to users that the user did not need in the window
 * view=privileges  privileges on a role that no member used in the window
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const window = parseWindow(url.searchParams.get('window'));
  const managed = url.searchParams.get('managed') === '1';
  const view = url.searchParams.get('view') === 'privileges' ? 'privileges' : 'grants';
  const search = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const like = `%${search}%`;
  const page = Math.max(0, Math.min(1000, Number(url.searchParams.get('page')) || 0));

  try {
    if (view === 'grants') {
      const { rows } = await snowflake.query(
        `SELECT r.USER_NAME, r.ROLE_NAME, r.GRANTED_AT, r.GRANTED_BY, r.PRIVILEGES_TOTAL, r.PRIVILEGES_EXCLUSIVE,
                r.EXCLUSIVE_UNVERIFIABLE, r.LAST_PRIMARY_USE, r.LAST_EXCLUSIVE_USE, r.LAST_NEEDED_DATE,
                u.USER_TYPE, u.DISABLED, u.LAST_SUCCESS_LOGIN,
                COUNT(*) OVER () AS TOTAL_ROWS
         FROM ${SCHEMA}.USER_ROLE_USAGE r
         JOIN ${SCHEMA}.USERS u ON u.USER_NAME = r.USER_NAME
         WHERE r.ROLE_NAME <> 'PUBLIC'
           AND COALESCE(r.LAST_NEEDED_DATE, '1900-01-01'::DATE) < CURRENT_DATE - ?
           AND ${userTypeFilter(managed)}
           AND (? = '' OR r.USER_NAME ILIKE ? OR r.ROLE_NAME ILIKE ?)
         ORDER BY r.PRIVILEGES_EXCLUSIVE DESC, r.USER_NAME, r.ROLE_NAME
         LIMIT ${PAGE_SIZE} OFFSET ?`,
        { binds: [window, search, like, like, page * PAGE_SIZE] },
      );
      return Response.json({ window, view, page, pageSize: PAGE_SIZE, total: Number(rows[0]?.TOTAL_ROWS ?? 0), rows });
    }

    const { rows } = await snowflake.query(
      `SELECT ROLE_KEY, ROLE_TYPE, PRIVILEGE, GRANTED_ON, OBJECT_FQN, RAW_NAME, CATEGORY, FEATURE_NAME, CONFIDENCE,
              MEMBER_USERS, LAST_USED_BY_ANY_MEMBER, GRANTED_AT,
              COUNT(*) OVER () AS TOTAL_ROWS
       FROM ${SCHEMA}.ROLE_PRIVILEGE_USAGE
       WHERE MEMBER_USERS > 0
         AND CATEGORY IN ('FEATURE', 'DATA ACCESS', 'CONTAINER')
         AND CONFIDENCE <> 'NONE'
         AND COALESCE(LAST_USED_BY_ANY_MEMBER, '1900-01-01'::DATE) < CURRENT_DATE - ?
         AND (? = '' OR ROLE_KEY ILIKE ? OR OBJECT_FQN ILIKE ? OR FEATURE_NAME ILIKE ? OR PRIVILEGE ILIKE ?)
       ORDER BY MEMBER_USERS DESC, ROLE_KEY, CATEGORY, FEATURE_NAME
       LIMIT ${PAGE_SIZE} OFFSET ?`,
      { binds: [window, search, like, like, like, like, page * PAGE_SIZE] },
    );
    return Response.json({ window, view, page, pageSize: PAGE_SIZE, total: Number(rows[0]?.TOTAL_ROWS ?? 0), rows });
  } catch (e) {
    return errorResponse('roles', e);
  }
}
