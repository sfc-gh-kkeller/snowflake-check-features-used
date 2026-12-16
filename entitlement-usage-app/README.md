# Entitlement Usage

A Snowflake App Runtime app for least-privilege reviews. For every user it shows:

- **what they can do**: effective privileges resolved through the full role hierarchy, including database roles and SNOWFLAKE database roles such as `CORTEX_USER`
- **what that unlocks**: each privilege is classified as *data access*, a *feature* (CREATE <object>, Cortex AI, tasks, warehouses, policies, …), *database/schema usage*, or *ownership*
- **whether they actually used it** in the last 7, 30 (default), 90 or 180 days
- **what could be removed**: stale role grants, role privileges no member used, and unused entitlements per user, with a generated **review-only** REVOKE script

The app never runs a REVOKE. It drafts the script and the reviewer runs it.

A second page, **Network** (`/network`), profiles client IPs, flags anomalies against each user's baseline, and reviews the account network allow-list. See the repository README for screenshots.

## Data model

Everything lives in `SECURITY_AUDIT.ENTITLEMENT_USAGE` and is built by [`../sql/01_setup.sql`](../sql/01_setup.sql). The procedure `REFRESH_ENTITLEMENT_USAGE()` rebuilds every table. `REFRESH_ENTITLEMENT_USAGE_HOURLY` first fills the `ACCOUNT_USAGE` latency gap from `INFORMATION_SCHEMA` and then calls it; `REFRESH_ENTITLEMENT_USAGE_DAILY` (05:00 UTC) is an `ACCOUNT_USAGE`-only fallback. The app's **Rebuild now** button runs the hourly task (a few minutes on a Small warehouse).

| Table | Grain | What it holds |
| --- | --- | --- |
| `USERS` | user | Active (not deleted) users with type, disabled flag, last login |
| `ROLE_EDGES` | parent→child | Role and database-role inheritance |
| `USER_DIRECT_ROLES` | user × role | Roles granted directly to a user (plus implicit PUBLIC) |
| `USER_EFFECTIVE_ROLES` | user × role | Every role a user inherits, with depth and an example path |
| `ROLE_PRIVILEGES` | role × privilege × object | Non-role grants held by each role or database role |
| `PRIVILEGE_CLASSIFICATION` | privilege × object type | Category, feature name, evidence method, confidence |
| `PRIVILEGE_QUERY_TYPE_MAP` | privilege × query type | Account privileges whose use shows up as a query type (editable) |
| `USER_ENTITLEMENTS` | user × privilege × object | Effective entitlements and the roles that grant them |
| `USAGE_EVENTS` | day × user × object / query type | Daily usage evidence from ACCESS_HISTORY, QUERY_HISTORY and Cortex usage views |
| `USER_ENTITLEMENT_USAGE` | user × privilege × object | **Main table:** entitlements joined to evidence, with `USES_7D/30D/90D/180D` and `LAST_USED_DATE` |
| `USER_ROLE_USAGE` | user × direct role | Whether each directly granted role was needed (primary role use, or use of privileges only it provides) |
| `ROLE_PRIVILEGE_USAGE` | role × privilege × object | Member count and the last time any member used it |
| `ROLE_USED`, `ROLE_DIRECT_USED`, `SECONDARY_USE` | role / user | Inputs to the no-signal heuristic (see below) |
| `LOGIN_BASE` | login event | Login history inside the lookback, reused by the network tables |
| `IP_ACTIVITY` | client IP | Logins, requests, failures, users, auth factors and last seen from login and ingress history |
| `IP_USER_PROFILE` | IP × user | First and last seen, auth factors and clients per user from each IP |
| `NETWORK_ANOMALIES` | event | Failed-login bursts, new IP, new auth factor, new client, dormant user returned |
| `NETWORK_CONFIG` | — | Anomaly thresholds: recent window (7 days), burst size (5 failures per hour) |
| `QUERY_GAP`, `LOGIN_GAP` | query / login event | Rows newer than `ACCOUNT_USAGE`, fetched live by the hourly task from `INFORMATION_SCHEMA` |
| `GAP_FILL_STATUS` | source | What the last gap fill fetched, whether it was truncated, its coverage check and any error |
| `QH_ALL` | query | `ACCOUNT_USAGE` query history plus `QUERY_GAP`, de-duplicated on `QUERY_ID` |
| `GAP_ACTIVE_USERS` | user | Users active after the newest `ACCESS_HISTORY` record; their zero-use rows are pending |
| `SOURCE_FRESHNESS` | source | How far each feed reaches, from `ACCOUNT_USAGE` and live |
| `REFRESH_LOCK` | — | Stops overlapping rebuilds |
| `CONFIG`, `REFRESH_LOG` | — | Lookback (default 180 days) and refresh metadata |

### How "used" is decided

| Evidence method | Applies to | Counted as used when | Confidence |
| --- | --- | --- | --- |
| `OBJECT_READ` / `OBJECT_WRITE` | SELECT, INSERT, UPDATE… on tables, views, stages; USAGE on functions and procedures | the user read or wrote that object (ACCESS_HISTORY) | high |
| `CONTAINER` | USAGE on a database or schema | the user touched any object inside it | high |
| `DDL_CREATE` | CREATE <X> on account, database or schema | the user created or replaced an X there | high |
| `WAREHOUSE` | USAGE on a warehouse | the user ran a query on it | high |
| `AI` | USE AI FUNCTIONS, CORTEX_* database roles, USAGE on agents | the user appears in Cortex AI or agent usage history | high |
| `QUERY_TYPE` | account privileges in `PRIVILEGE_QUERY_TYPE_MAP` | a matching query type ran (for example GRANT/REVOKE for MANAGE GRANTS) | medium |
| `OBJECT_PREFIX` | SNOWFLAKE `*_VIEWER` / `*_READER` database roles | the user read SNOWFLAKE.* objects | medium |
| `OBJECT_ANY` | ownership and other object privileges | any activity on the object | low |
| `NO_SIGNAL` | e.g. USAGE on integrations, secrets, network rules; many account privileges | never counted as unused; review manually | none |

For `NO_SIGNAL` rows, two optional flags are computed per window. `INFERRED_UNUSED_<n>D` is conservative: no session activated any role that grants the privilege, including roles above it. `CANDIDATE_UNUSED_<n>D` only checks whether the granting role was ever a session's primary role. The first is safe but often clears nothing, because ACCOUNTADMIN sessions reach almost every role. The second finds more but can miss use through inheritance, so it is a review queue, not a revoke list. Privileges granted to PUBLIC cannot be inferred, and users who ran secondary-role sessions in the window are excluded.

Privileges are matched by user, not by role, so use through secondary roles counts. A **stale role grant** is one the user neither used as primary role nor needed for any privilege only that role provides.

### Limitations

- `ACCOUNT_USAGE` lags 45 minutes to 4 hours depending on the view and keeps one year; the lookback is set in `CONFIG` (180 days). Queries and logins are gap-filled live; object access and ingress are not, so users active after the object-access cut-off are marked pending instead of unused.
- Some privileges leave no per-user trail (`NO_SIGNAL`). They are shown but never proposed for revocation.
- Revoking a privilege from a role affects every member. The script lists who else used it in the window and leaves those statements commented out.
- OWNERSHIP cannot be revoked (only transferred), and PUBLIC cannot be revoked from a user.
- Network: only the account policy's `ALLOWED_IP_LIST` is analysed, and both login and ingress history count as activity. An unlisted IP that succeeds against the service does not prove the policy is broken; evaluate a candidate policy before changing anything.

## Running it

```bash
# 1. Build the tables, procedure and daily task (ACCOUNTADMIN or a role with IMPORTED PRIVILEGES on SNOWFLAKE)
snow sql -c <connection> -f ../sql/01_setup.sql
snow sql -c <connection> -q "CALL SECURITY_AUDIT.ENTITLEMENT_USAGE.REFRESH_ENTITLEMENT_USAGE()"

# 2. Local dev: .env.local picks the SnowCLI profile
echo "SNOWFLAKE_DEV_CONNECTION=<connection>" > .env.local
npm install
npm run dev          # http://localhost:3000

# 3. Deploy (serverless)
snow app deploy --connection <connection>
```

All queries use **owner's rights**: the app shows the account-wide picture to everyone allowed to open it. Control who can open it by granting the app only to your security reviewers' role.

Never run `node .next/standalone/server.js` locally: it serves no static assets. Use `npm run dev` or `npm run start`.

## Code map

- `app/api/summary`: headline and category ledger
- `app/api/users`, `app/api/user`: user list and user detail (roles and entitlements)
- `app/api/roles`: stale role grants (`view=grants`) and role privileges no member used (`view=privileges`)
- `app/api/features`: feature holders versus users
- `app/api/script`: builds the REVOKE script (`lib/revoke.ts`, unit-tested in `__tests__/lib/revoke.test.ts`)
- `app/api/refresh`: POST starts the hourly task (gap fill, then rebuild); GET reports the run's state so the button can follow it (`lib/rebuild.ts`, unit-tested)
- `app/api/freshness`: how current each feed is (`lib/freshness.ts`, unit-tested)
- `app/api/network/ips`, `network/ip`: active IPs and the users behind one IP
- `app/api/network/anomalies`: anomaly events and counts per rule
- `app/api/network/policy`: allow-list entries classified by activity (`lib/policy-logic.ts`, `lib/cidr.ts`)
- `app/api/network/script`: drafts a candidate network policy and evaluation call, never activates it
- `lib/network.ts`: reads the live account policy; pages `IP_ACTIVITY` because the SDK returns at most 1,000 rows per query
- `components/`: dashboard, hero, panels, user sheet, change-order tray

## Design brief

- **Who and when:** a security engineer or IAM reviewer in the middle of a least-privilege review, deciding which grants to remove before writing a change ticket.
- **The one question:** how much of the access people hold went unused in the selected window (default 30 days), and whose is it?
- **Focal element:** one oversized "unused" percentage in redline ink, staged on a ruled ledger panel next to a share strip showing used, unused and unverifiable entitlements for each category.
- **Direction:** an auditor's ledger. Warm paper (#f3eee4) with ink-black text and a single redline red accent (#c23a22) that marks only unused or revocable items; used items take a muted sage. Newsreader serif for display, Public Sans for text, JetBrains Mono for identifiers. Light by default, with a "carbon copy" dark variant. Deliberately *not* a neon dark SOC console and not a row of stat cards.
- **Signature detail:** unused entitlements are struck through with a thin red rule and get a red tick in the margin, like a redlined ledger. The revoke script is presented as a typed "change order" sheet.
- **Next step:** select a user to see their roles and entitlements, tick the unused ones (or stale role grants, or role privileges no member used), then generate a review-only REVOKE script to copy or download as `.sql`. Nothing is ever executed by the app.
- **Trust:** every number comes from `SECURITY_AUDIT.ENTITLEMENT_USAGE`, rebuilt daily from `SNOWFLAKE.ACCOUNT_USAGE` (UTC, up to ~3h latency). The header shows the refresh time. Each row carries a confidence label (high, medium, low, or none) and the evidence method behind it. Headline numbers are checked against direct SQL.
