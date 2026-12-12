<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/TabularisDB/tabularis/main/.github/assets/banner-dark.png" />
    <img src="https://raw.githubusercontent.com/TabularisDB/tabularis/main/.github/assets/banner-light.png" alt="Tabularis" width="600" />
  </picture>
  <br/>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/TabularisDB/planetscale-plugin/main/assets/planetscale-banner-dark.svg" />
    <img src="https://raw.githubusercontent.com/TabularisDB/planetscale-plugin/main/assets/planetscale-banner-light.svg" alt="PlanetScale cloud workspace" width="600" />
  </picture>
</div>

# planetscale-plugin

<p align="center">
  <a href="https://github.com/TabularisDB/planetscale-plugin/actions/workflows/ci.yml"><img src="https://github.com/TabularisDB/planetscale-plugin/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

A [PlanetScale](https://planetscale.com/) cloud workspace in development for
[Tabularis](https://github.com/TabularisDB/tabularis), the open-source database client.
It supports PlanetScale's Vitess (MySQL) databases.

> **Development status:** Preview. The runtime is tested against MySQL 8 and a local
> Vitess cluster (`vttestserver`). The PlanetScale API is tested with mocked responses
> and a live organization without databases. Import and the service tabs have not yet
> run against a live PlanetScale database; see the
> [implementation plan](docs/IMPLEMENTATION_PLAN.md).

## Table of Contents

- [Features](#features)
- [Connection Configuration](#connection-configuration)
- [Security](#security)
- [Installation](#installation)
- [How It Works](#how-it-works)
- [Supported Operations](#supported-operations)
- [Building from Source](#building-from-source)
- [Development](#development)
- [Changelog](#changelog)
- [License](#license)

## Features

- **Organization sign-in and branch import.** Connect a PlanetScale organization with
  a service token, pick a database and branch, and choose the access level. Tabularis
  creates a dedicated branch password, checks that it works and saves the connection
  with the password in the system keychain. Production branches default to read-only
  access.
- **MySQL on Vitess.** Browse keyspaces, tables, views, triggers and routines, run SQL
  in the editor and notebooks with paged results, edit rows, cancel running queries and
  use Visual EXPLAIN (including `EXPLAIN ANALYZE`).
- **Branch services in the Explorer.** Each row opens an editor tab:

  | Service | What it shows |
  | --- | --- |
  | Overview | Database state and region, the imported branch, its keyspaces and the connected user. |
  | Branches | Production and development branches, with their parent, safe migrations and cluster size. |
  | Deploy requests | Open and closed deploy requests, with the DDL each one applies. |
  | Insights | Top queries of the branch by total time, for the last hour, 6 hours, day or week. |
  | Schema health | Open schema recommendations and schema lint problems. |
  | Backups | Backups of the branch, newest first. |

  Every tab links to the matching page of the PlanetScale dashboard. Apart from the
  branch password created during import, this release only reads: it never creates
  branches, deploys or deletes anything.

## Connection Configuration

1. In PlanetScale, create a
   [service token](https://planetscale.com/docs/api/service-tokens) under
   **Organization settings › Service tokens**, and give it these permissions:

   | Scope | Permissions |
   | --- | --- |
   | Organization | `read_databases` |
   | Database | `read_database`, `read_branch`, `read_deploy_request`, `read_backups` |
   | Database, to import | `connect_branch` for development branches; `connect_production_read_only_branch` for read-only access to production branches; `connect_production_branch` for read/write or admin access to production branches |

   Service tabs whose permission is missing say so; the other tabs keep working.
2. In Tabularis, add a connection and choose **PlanetScale**, or open
   **Settings › Plugins › PlanetScale › Connect PlanetScale**. Paste the token as
   `<id>:pscale_tkn_…` or as the token alone. Tabularis keeps it in the system keychain.
3. Choose the organization, database and branch, then the access level:

   | Access | PlanetScale role | Default for |
   | --- | --- | --- |
   | Read only | `reader` | Production branches |
   | Read and write | `readwriter` | Development branches |
   | Administrator | `admin` | — |

4. Import. Tabularis creates a password named `tabularis-<timestamp>` on the branch,
   connects to its `*.psdb.cloud` host with verified TLS and saves the connection. If
   the check fails, the error names the password so you can delete it in the
   dashboard.

PostgreSQL databases on PlanetScale are listed but cannot be imported by this plugin.
The connection stores the organization, database, branch and password name next to its
credentials, so the service tabs know which branch they belong to. Service tabs use
the service token; SQL uses only the saved connection's own user and password.

To reach a branch through `pscale connect`, edit the connection, set the host to
`127.0.0.1` with the local port, and set SSL mode to `disable`. TLS can be turned off
only for loopback hosts.

## Security

- **TLS is always verified.** Connections to PlanetScale require TLS 1.2 or later and
  verify the certificate chain against the system roots and the host name.
- **Least privilege by default.** Production branches default to a read-only password,
  and the import warns before creating a writable one.
- **Credentials stay in the host.** The service token and branch passwords live in the
  system keychain. The UI hands them to Tabularis and cannot read them back. The
  runtime receives the token only for account requests and never copies it into a
  connection.
- **Errors do not echo secrets.** API and connection errors use fixed messages, and the
  runtime removes connection URIs, service tokens and branch passwords from any error
  it returns.

## Installation

There is no published release yet. To try the plugin locally, follow
[Building from Source](#building-from-source). Release archives target Linux, macOS
and Windows on x64 and ARM64. Each ZIP contains the runtime, its production
dependencies and the `.tabularium` manifest. Tabularis runs the plugin with Node.js
22 or later.

## How It Works

Tabularis starts `dist/driver.js` with Node.js and sends one JSON-RPC 2.0 message per
line over stdin. The runtime writes responses to stdout and uses the request ID to
identify each reply. The
[plugin guide](https://github.com/TabularisDB/tabularis/blob/main/plugins/PLUGIN_GUIDE.md)
defines the host contract, including the provider account and workspace extensions
that cloud plugins use.

Every database request opens its own connection with
[mysql2](https://github.com/sidorares/node-mysql2), so cancelling one request never
affects another. Vitess keyspaces appear as databases in the Explorer.

## Supported Operations

| Group | Methods |
| --- | --- |
| Lifecycle | `initialize`, `ping`, `cancel` (notification) |
| Metadata | `test_connection`, `get_databases`, `get_schemas`, `get_tables`, `get_columns`, `get_indexes`, `get_foreign_keys`, `get_views`, `get_view_definition`, `get_view_columns`, `get_routines`, `get_routine_parameters`, `get_routine_definition`, `get_triggers`, `get_trigger_definition`, `get_schema_snapshot`, `get_all_columns_batch`, `get_all_foreign_keys_batch` |
| Queries and rows | `execute_query` (paging, 10,000-row and 8 MiB limits), `explain_query`, `insert_record`, `update_record`, `delete_record` |
| Account extension | `account_organizations`, `account_databases`, `account_branches`, `account_import` (host import only), `account_overview`, `account_deploy_requests`, `account_deploy_request`, `account_insights`, `account_schema_health`, `account_backups` |
| Connection extension | `planetscale_context`, `planetscale_status` |

Other methods, including DDL generation, return JSON-RPC error `-32601`. Statements time
out after 30 seconds; a cancelled or timed-out query is stopped on the server with
`KILL QUERY`.

## Building from Source

With Node.js 22+ and pnpm 10 installed, run from the repository root:

```sh
pnpm install
pnpm --dir ui install
pnpm build
```

The runtime is written to `dist/driver.js` and the UI bundles to `ui/dist/`. To install
the build into your local Tabularis plugin directory, run `pnpm install:dev` and
restart Tabularis. `pnpm package` writes the release archive for the current platform.

## Development

### Running tests

```sh
pnpm build
pnpm test            # runtime: protocol, account API, extension scope, SQL helpers, values
pnpm test:ui         # UI helpers and locale coverage
pnpm typecheck:ui
pnpm format:check
```

The database tests are opt-in and need a server:

```sh
docker run -d --name ps-mysql -e MYSQL_ROOT_PASSWORD=test -e MYSQL_DATABASE=planetscale_test \
  -p 127.0.0.1:33306:3306 mysql:8.0
MYSQL_TEST_URL=mysql://root:test@127.0.0.1:33306/planetscale_test pnpm test
```

To run them against Vitess, start `vitess/vttestserver:mysql80` and add
`MYSQL_TEST_FLAVOR=vitess`. CI runs both.

### Manual JSON-RPC test

```sh
echo '{"jsonrpc":"2.0","id":1,"method":"initialize"}' | node dist/driver.js
```

The reply contains the same ID and a null result.

### Contributing and releases

Open a focused PR against `main` with a Conventional Commits title such as
`feat(account): show deploy request comments`. Describe how to verify the change and
which PlanetScale resources it needs. Never commit service tokens or branch passwords,
including in test fixtures.

Translations live in `locales/` (English and Italian). Add every new key to each
file; `pnpm test:ui` fails when a key is missing.

For a release, align the versions in `package.json` and `.tabularium` and add a
versioned changelog entry. Pushing a matching `v*` tag builds the platform archives
and attaches them, the manifest and their checksums to the GitHub release.

## Changelog

See the [changelog](CHANGELOG.md) for changes by version.

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party attributions.
PlanetScale names and marks belong to PlanetScale, Inc.; this project is not affiliated
with PlanetScale.
