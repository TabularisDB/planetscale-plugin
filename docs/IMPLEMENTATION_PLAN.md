# PlanetScale cloud workspace implementation plan

PlanetScale databases run on Vitess and speak the MySQL protocol, with a REST API for
organizations, branches, passwords, deploy requests and Insights. The plugin follows
the provider-workspace model of the
[Supabase plugin](https://github.com/TabularisDB/supabase-plugin): the user connects
an organization once, imports a database branch as a regular Tabularis connection,
and reads the branch's services from native Explorer rows and editor tabs.

Each step below must be validated against a real PlanetScale database, not only
against a local MySQL or Vitess server. PlanetScale has no free plan, so live checks
need a paid database or a sponsored one.

## Ground rules

- **Account credentials stay in the host.** The service token is stored by Tabularis
  with `usePluginAccount().connect()` and only reaches the runtime inside the
  `account` extension scope. UI code never reads it back.
- **SQL access comes from the saved connection.** Database methods use the host, user
  and password of the active connection, never the service token or another
  connection's credentials.
- **TLS is always verified.** PlanetScale hosts present publicly trusted certificates.
  The runtime requires TLS 1.2+, verifies the chain and the host name, and allows
  plain connections only to loopback hosts (for `pscale connect`).
- **Least privilege.** Import creates one password per connection with the role the
  user picks. Production branches default to `reader`.
- **No hidden side effects.** Besides the branch password created on import, discovery
  and the service tabs only read. Anything that creates, deploys, reverts or deletes a
  resource needs its own explicit action and confirmation.

## 1. Connect an organization and import a branch

> **Status:** implemented; tested with a mocked API and a live empty organization.

- Store a service token (`pscale_tkn_…`, or `<id>:<token>`) as the account credential.
- List organizations, databases (Vitess only; Postgres databases are shown as
  unsupported) and branches, with production, readiness and safe-migration state.
- Create a branch password (`POST …/branches/{branch}/passwords`) named
  `tabularis-<timestamp>` with the chosen role, then connect with it before saving.
  New passwords can take a moment to propagate, so the check retries briefly.
- Save the organization, database, branch, production flag, role and password name in
  the connection's provider bundle.

Validation: a live import of a development and a production branch, with each role.

## 2. MySQL runtime on Vitess

> **Status:** implemented; tested against MySQL 8.0 and `vttestserver` (Vitess, MySQL 8.0).

Metadata through `information_schema` and `SHOW CREATE …`, keyspaces as databases,
paged queries with row and byte limits, row edits with bound values, BLOB previews,
server-side cancellation with `KILL QUERY`, and Visual EXPLAIN with the same parser
chain as the built-in MySQL driver. Still to check live: sharded keyspaces, foreign
key mode, `EXPLAIN ANALYZE` support and query timeouts imposed by PlanetScale.

## 3. Read-only service panels

> **Status:** implemented; needs live verification of each API response.

Explorer rows open editor tabs for the overview and keyspaces, branches, deploy
requests with their DDL operations, Insights top queries, schema recommendations and
lint, and backups. Each panel links to the matching dashboard page, and a missing
token permission shows as "not available" instead of failing the tab.

## 4. Branch workflow

Create development branches from the workspace, import them as connections, open a
deploy request from a branch and follow its deployment. Deploy, revert and delete
actions need typed confirmations and the matching token permissions.

## 5. Password lifecycle

List the passwords Tabularis created, show their expiry and delete them when the
connection is removed. Offer password renewal when PlanetScale reports an expired
password.

## 6. Sign-in without a service token

Replace the service token with PlanetScale OAuth once the host supports a provider
OAuth redirect, so users authorize Tabularis without creating tokens by hand.

## 7. Qualify the first release

Record the tested database configuration (region, cluster size, sharding, safe
migrations) and the token permissions required. Verify installation from the
packaged archives on every platform, capture screenshots against a demo database,
publish a prerelease and submit the tested manifest to the registry.
