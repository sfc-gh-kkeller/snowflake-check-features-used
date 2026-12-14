# Entitlement Usage for Snowflake

A Snowflake App Runtime app that helps a security team apply least privilege. It answers two questions that Snowflake does not answer in one place:

1. **Who can do what?** Effective privileges per user, resolved through the full role hierarchy, and what features and data each privilege unlocks.
2. **Is it actually used?** Whether each entitlement was exercised in the last 7, 30 (default), 90 or 180 days, so unused access can be reviewed and revoked.

A second page covers the network side: which client IPs connect, as whom and with which auth methods, what looks unusual against each user's own baseline, and which network allow-list entries have gone unused.

The app never changes anything in your account. It drafts SQL for a reviewer to read and run.

> Screenshots below come from a demo account. User names, role names, emails, IP addresses, the account name and the network policy name are replaced with placeholders; IPs use documentation ranges.

## Entitlement usage

![Entitlement usage dashboard](docs/screenshots/dashboard.png)

- One headline: the share of measurable feature and data-access entitlements that went unused in the window.
- A ledger by category (data access, features, database/schema usage, ownership), then views for users, stale role grants, role privileges no member used, and features.
- Pick a user to see every role they hold and every effective entitlement, with a confidence label that says how the usage was measured.
- Tick items and generate a **review-only REVOKE script**. Statements for privileges that other role members still use are left commented out.

A dark theme is included: see [`docs/screenshots/dashboard-dark.png`](docs/screenshots/dashboard-dark.png).

## Network

![Clients and IPs](docs/screenshots/network-clients.png)

- **Clients & IPs:** every IP with a login or ingress request in the window, whether the live allow-list covers it, and internal ranges labeled. Open an IP to see its users, auth methods and clients.
- **Anomalies:** failed-login bursts, a new IP for a user, a new auth method, a new client, and dormant users who return. Each is compared with that user's own earlier history.
- **Allow-list:** each entry of the account network policy classified as active, unused or never seen, with a drafted candidate policy to evaluate.

![Anomalies](docs/screenshots/network-anomalies.png)

![Allow-list review](docs/screenshots/network-allowlist.png)

## How it works

Everything is derived from `SNOWFLAKE.ACCOUNT_USAGE` and stored in `SECURITY_AUDIT.ENTITLEMENT_USAGE`:

| Source | Used for |
| --- | --- |
| `GRANTS_TO_USERS`, `GRANTS_TO_ROLES`, `USERS` | Who holds which role, and what each role can do |
| `ACCESS_HISTORY`, `QUERY_HISTORY` | Whether objects, warehouses and query types were used |
| `USER_AI_USAGE_HISTORY`, `CORTEX_AGENT_USAGE_HISTORY` | Whether Cortex AI features were used |
| `LOGIN_HISTORY`, `INGRESS_NETWORK_ACCESS_HISTORY` | Client IPs, auth methods and request activity |

A stored procedure rebuilds every table and a daily task runs it. The app reads the tables, so pages stay fast.

### How "used" is decided

Each privilege is matched to the strongest evidence Snowflake records for it, and every row carries a confidence label. Reads and writes on tables, views and stages, `CREATE <object>`, warehouse usage and Cortex AI are **high** confidence. Account privileges inferred from query types are **medium**. Some privileges leave no per-user trail at all (for example `USAGE` on an integration or secret); those are shown as **no signal** and are never counted as unused. See [`entitlement-usage-app/README.md`](entitlement-usage-app/README.md) for the full table.

## Limits worth knowing

- `ACCOUNT_USAGE` lags by up to about three hours, and the tables are a snapshot from the last refresh.
- Privileges belong to roles, so revoking one from a role affects every member. The script lists who else still uses each privilege.
- For privileges with no signal, an optional heuristic marks a privilege as a **candidate** when its granting role was never an active primary role. It cannot see use through roles above it (for example an ACCOUNTADMIN session), so candidates must be verified before revoking.
- Unlisted IPs can still succeed against the service for reasons the logs do not show (other request paths, private connectivity). Do not remove allow-list entries on ingress activity alone: evaluate a candidate policy with `SNOWFLAKE.NETWORK_SECURITY.EVALUATE_CANDIDATE_NETWORK_POLICY` first. See the [network policy advisor docs](https://docs.snowflake.com/en/user-guide/network-policy-advisor).
- Only the account-level policy's `ALLOWED_IP_LIST` is analysed. Network-rule entries and user-level policies are not.
- The app runs with the owner's rights, so anyone who can open it sees the account-wide picture. Grant it only to your security reviewers.

## Setup

Prerequisites: the [Snowflake CLI](https://docs.snowflake.com/en/developer-guide/snowflake-cli/index) (`snow`), Node.js, and a role with `IMPORTED PRIVILEGES` on the `SNOWFLAKE` database (ACCOUNTADMIN works).

```bash
# 1. Create the tables, refresh procedure and daily task
snow sql -c <connection> -f sql/01_setup.sql
snow sql -c <connection> -q "CALL SECURITY_AUDIT.ENTITLEMENT_USAGE.REFRESH_ENTITLEMENT_USAGE()"   # a few minutes on a Small warehouse

# 2. Run locally
cd entitlement-usage-app
echo "SNOWFLAKE_DEV_CONNECTION=<connection>" > .env.local
npm install
npm run dev     # http://localhost:3000

# 3. Deploy to Snowflake App Runtime
snow app deploy --connection <connection>
```

`sql/01_setup.sql` sets the warehouse for the task (`S2`) and the manifest in `entitlement-usage-app/app.yml` sets the database, schema and query warehouse. Change those to match your account before running.

## Repository layout

| Path | What it is |
| --- | --- |
| `sql/01_setup.sql` | Tables, privilege classification, refresh procedure, daily task |
| `entitlement-usage-app/` | The Next.js app and its tests (see its README for the data model and code map) |
| `docs/screenshots/` | Redacted screenshots used in this README |

## License

No license has been chosen yet. Until one is added, all rights are reserved by the author.
