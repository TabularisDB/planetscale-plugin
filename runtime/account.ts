import type {Params} from './rpc.js';
import {apiClient, apiPath, ApiError, optional, type ApiClient} from './api.js';
import {close, connect, query, type Endpoint} from './database.js';
import {name, secret, ValidationError} from './validation.js';

/** Account-scoped methods. account_import is invoked only by the host import operation. */
export const accountMethods = new Set([
    'account_organizations',
    'account_databases',
    'account_branches',
    'account_import',
    'account_overview',
    'account_deploy_requests',
    'account_deploy_request',
    'account_insights',
    'account_schema_health',
    'account_backups',
]);

export const SERVICE_TOKEN = 'PLANETSCALE_SERVICE_TOKEN';
export const roles = ['reader', 'readwriter', 'admin'] as const;
export type Role = (typeof roles)[number];
const periods = new Set(['1h', '6h', '1d', '7d']);

interface Organization {
    name: string;
    plan?: string;
}
interface Database {
    name: string;
    kind?: string;
    state?: string;
    ready?: boolean;
    plan?: string;
    region?: {slug?: string; display_name?: string};
    default_branch?: string;
    branches_count?: number;
    production_branches_count?: number;
    development_branches_count?: number;
    sharded?: boolean;
    require_approval_for_deploy?: boolean;
    allow_data_branching?: boolean;
    foreign_keys_enabled?: boolean;
    insights_enabled?: boolean;
    open_schema_recommendations_count?: number;
    html_url?: string;
    created_at?: string;
}
interface Branch {
    name: string;
    production?: boolean;
    ready?: boolean;
    state?: string;
    safe_migrations?: boolean;
    sharded?: boolean;
    shard_count?: number;
    parent_branch?: string | null;
    region?: {slug?: string; display_name?: string};
    cluster_name?: string;
    created_at?: string;
    updated_at?: string;
}
interface Password {
    id?: string;
    name?: string;
    role?: string;
    username?: string;
    plain_text?: string;
    access_host_url?: string;
}

function databaseSummary(value: Database) {
    return {
        name: value.name,
        kind: value.kind ?? 'mysql',
        supported: (value.kind ?? 'mysql') === 'mysql',
        state: value.state ?? null,
        ready: value.ready ?? value.state === 'ready',
        plan: value.plan ?? null,
        region: value.region?.display_name ?? value.region?.slug ?? null,
        defaultBranch: value.default_branch ?? null,
        branches: value.branches_count ?? null,
        productionBranches: value.production_branches_count ?? null,
        developmentBranches: value.development_branches_count ?? null,
        sharded: value.sharded ?? false,
        requireApproval: value.require_approval_for_deploy ?? false,
        foreignKeys: value.foreign_keys_enabled ?? null,
        insights: value.insights_enabled ?? null,
        openRecommendations: value.open_schema_recommendations_count ?? null,
        createdAt: value.created_at ?? null,
    };
}

function branchSummary(value: Branch) {
    return {
        name: value.name,
        production: value.production ?? false,
        ready: value.ready ?? false,
        state: value.state ?? null,
        safeMigrations: value.safe_migrations ?? false,
        sharded: value.sharded ?? false,
        shards: value.shard_count ?? null,
        parent: value.parent_branch ?? null,
        region: value.region?.display_name ?? value.region?.slug ?? null,
        clusterSize: value.cluster_name ?? null,
        createdAt: value.created_at ?? null,
        updatedAt: value.updated_at ?? null,
    };
}

/** MySQL endpoints of PlanetScale are served from psdb.cloud host names. */
const hostPattern = /^(?=.{1,253}$)[a-z0-9-]+(\.[a-z0-9-]+)*\.psdb\.cloud$/;
const userPattern = /^[A-Za-z0-9_.-]{1,128}$/;

export function passwordEndpoint(
    password: Password,
    database: string,
): Omit<Endpoint, 'tls'> & {passwordId: string | null; passwordName: string | null} {
    const host = password.access_host_url?.toLowerCase().replace(/^mysql:\/\//, '');
    if (!host || !hostPattern.test(host))
        throw new ApiError('PlanetScale returned an unexpected database host');
    if (!password.username || !userPattern.test(password.username))
        throw new ApiError('PlanetScale returned an unexpected database user name');
    let plain: string;
    try {
        plain = secret(password.plain_text, 'password');
    } catch {
        throw new ApiError('PlanetScale did not return the new password');
    }
    return {
        host,
        port: 3306,
        user: password.username,
        password: plain,
        database,
        passwordId: password.id ?? null,
        passwordName: password.name ?? null,
    };
}

function role(value: unknown): Role {
    if (typeof value !== 'string' || !(roles as readonly string[]).includes(value))
        throw new ValidationError('Choose the reader, read/write or admin role');
    return value as Role;
}

/** A recognisable, unique name for the branch password shown in the PlanetScale dashboard. */
export function passwordName(now = new Date()): string {
    return `tabularis-${now.toISOString().slice(0, 19).replace(/[-:]/g, '').toLowerCase()}z`;
}

const DATABASE_PERMISSION = 'read_database';
const BRANCH_PERMISSION = 'read_branch';

async function getDatabase(client: ApiClient, organization: string, database: string) {
    const value = await client.get<Database>(
        apiPath('organizations', organization, 'databases', database),
        {
            permission: DATABASE_PERMISSION,
        },
    );
    if (value.name !== database) throw new ApiError('PlanetScale returned a different database');
    return value;
}

async function getBranch(
    client: ApiClient,
    organization: string,
    database: string,
    branch: string,
) {
    const value = await client.get<Branch>(
        apiPath('organizations', organization, 'databases', database, 'branches', branch),
        {permission: BRANCH_PERMISSION},
    );
    if (value.name !== branch) throw new ApiError('PlanetScale returned a different branch');
    return value;
}

function requireMysql(value: Database) {
    if ((value.kind ?? 'mysql') !== 'mysql')
        throw new ApiError(
            'This is a PlanetScale Postgres database. The plugin supports Vitess (MySQL) databases',
        );
    if (value.state === 'sleeping' || value.state === 'sleep_in_progress')
        throw new ApiError('This database is asleep. Wake it from the PlanetScale dashboard first');
    if (value.state && value.state !== 'ready')
        throw new ApiError('This database is not ready for connections yet');
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A new branch password can take a moment to reach every edge region, so a refused
 * login is retried briefly before the import fails.
 */
async function verifyEndpoint(target: Endpoint): Promise<void> {
    for (let attempt = 0; ; attempt++) {
        try {
            const connection = await connect(target);
            try {
                await query(connection, 'SELECT 1');
            } finally {
                await close(connection);
            }
            return;
        } catch (error) {
            if (
                attempt >= 3 ||
                !(error instanceof Error) ||
                !/rejected the user name/.test(error.message)
            )
                throw error;
            await wait(1500);
        }
    }
}

function names(args: Params, ...keys: ('organization' | 'database' | 'branch')[]) {
    return keys.map((key) => name(args[key], key));
}

/** Account calls receive only the credential the host stored for this provider. */
export async function account(
    method: string,
    args: Params,
    secrets: Record<string, string>,
    fetcher: typeof fetch = globalThis.fetch,
    verify: (target: Endpoint) => Promise<void> = verifyEndpoint,
): Promise<unknown> {
    if (!accountMethods.has(method))
        throw new ValidationError('Unsupported PlanetScale account method');
    const client = apiClient(secrets[SERVICE_TOKEN], fetcher);
    switch (method) {
        case 'account_organizations': {
            const organizations = await client.list<Organization>(apiPath('organizations'));
            return {
                organizations: organizations
                    .map((item) => ({name: item.name, plan: item.plan ?? null}))
                    .sort((a, b) => a.name.localeCompare(b.name)),
            };
        }
        case 'account_databases': {
            const [organization] = names(args, 'organization');
            const databases = await client.list<Database>(
                apiPath('organizations', organization, 'databases'),
                {permission: 'read_databases'},
            );
            return {
                databases: databases
                    .map(databaseSummary)
                    .sort(
                        (a, b) =>
                            Number(b.supported) - Number(a.supported) ||
                            a.name.localeCompare(b.name),
                    ),
            };
        }
        case 'account_branches': {
            const [organization, database] = names(args, 'organization', 'database');
            const branches = await client.list<Branch>(
                apiPath('organizations', organization, 'databases', database, 'branches'),
                {permission: BRANCH_PERMISSION},
            );
            return {
                branches: branches
                    .map(branchSummary)
                    .sort(
                        (a, b) =>
                            Number(b.production) - Number(a.production) ||
                            a.name.localeCompare(b.name),
                    ),
            };
        }
        case 'account_import': {
            const [organization, database, branch] = names(
                args,
                'organization',
                'database',
                'branch',
            );
            const selected = role(args.role);
            const value = await getDatabase(client, organization, database);
            requireMysql(value);
            const target = await getBranch(client, organization, database, branch);
            if (!target.ready) throw new ApiError('This branch is not ready for connections yet');
            const production = target.production ?? false;
            const password = await client.post<Password>(
                apiPath(
                    'organizations',
                    organization,
                    'databases',
                    database,
                    'branches',
                    branch,
                    'passwords',
                ),
                {name: passwordName(), role: selected},
                {
                    permission: production
                        ? selected === 'reader'
                            ? 'connect_production_read_only_branch'
                            : 'connect_production_branch'
                        : 'connect_branch',
                },
            );
            const resolved = passwordEndpoint(password, value.name);
            try {
                // Saving a connection that cannot log in would only fail later in the Explorer.
                await verify({...resolved, tls: true});
            } catch (error) {
                const reason = error instanceof Error ? error.message : 'The login failed';
                const created = resolved.passwordName
                    ? `The branch password ${resolved.passwordName} was created`
                    : 'A branch password was created';
                throw new Error(
                    `${reason}. ${created}; delete it in the PlanetScale dashboard if you do not retry.`,
                );
            }
            const warnings: string[] = [];
            if (production && selected !== 'reader')
                warnings.push(
                    'This connection can change data on a production branch. Import it again with the reader role for read-only access.',
                );
            if (production && target.safe_migrations)
                warnings.push(
                    'Safe migrations are on for this branch: schema changes must go through a deploy request.',
                );
            return {
                name: `${value.name} · ${branch}`,
                params: {
                    driver: 'planetscale',
                    host: resolved.host,
                    port: resolved.port,
                    username: resolved.user,
                    password: resolved.password,
                    database: resolved.database,
                    ssl_mode: 'verify-full',
                    save_in_keychain: true,
                },
                secrets: {
                    PLANETSCALE_ORGANIZATION: organization,
                    PLANETSCALE_DATABASE: value.name,
                    PLANETSCALE_BRANCH: branch,
                    PLANETSCALE_PRODUCTION: String(production),
                    PLANETSCALE_ROLE: selected,
                    ...(resolved.passwordName
                        ? {PLANETSCALE_PASSWORD_NAME: resolved.passwordName}
                        : {}),
                },
                warnings,
            };
        }
        case 'account_overview': {
            const [organization, database, branch] = names(
                args,
                'organization',
                'database',
                'branch',
            );
            const [value, target, keyspaces] = await Promise.all([
                getDatabase(client, organization, database),
                optional(() => getBranch(client, organization, database, branch)),
                optional(() =>
                    client.list<{
                        name: string;
                        shards?: number;
                        sharded?: boolean;
                        replicas?: number;
                        cluster_name?: string;
                        ready?: boolean;
                    }>(
                        apiPath(
                            'organizations',
                            organization,
                            'databases',
                            database,
                            'branches',
                            branch,
                            'keyspaces',
                        ),
                        {permission: BRANCH_PERMISSION},
                    ),
                ),
            ]);
            return {
                database: databaseSummary(value),
                branch: target.available
                    ? {available: true, ...branchSummary(target.value)}
                    : target,
                keyspaces: keyspaces.available
                    ? {
                          available: true,
                          keyspaces: keyspaces.value.map((keyspace) => ({
                              name: keyspace.name,
                              sharded: keyspace.sharded ?? false,
                              shards: keyspace.shards ?? null,
                              replicas: keyspace.replicas ?? null,
                              clusterSize: keyspace.cluster_name ?? null,
                              ready: keyspace.ready ?? null,
                          })),
                      }
                    : keyspaces,
            };
        }
        case 'account_deploy_requests': {
            const [organization, database] = names(args, 'organization', 'database');
            const state = args.state === 'closed' ? 'closed' : 'open';
            const result = await optional(() =>
                client.list<{
                    number: number;
                    branch: string;
                    into_branch: string;
                    approved?: boolean;
                    state: string;
                    deployment_state?: string;
                    actor?: {display_name?: string};
                    created_at?: string;
                    updated_at?: string;
                    deployed_at?: string | null;
                    num_comments?: number;
                }>(
                    apiPath(
                        'organizations',
                        organization,
                        'databases',
                        database,
                        'deploy-requests',
                    ),
                    {
                        query: {state},
                        permission: 'read_deploy_request',
                    },
                ),
            );
            if (!result.available) return result;
            return {
                available: true,
                deployRequests: result.value
                    .map((item) => ({
                        number: item.number,
                        branch: item.branch,
                        intoBranch: item.into_branch,
                        state: item.state,
                        deploymentState: item.deployment_state ?? null,
                        approved: item.approved ?? false,
                        author: item.actor?.display_name ?? null,
                        comments: item.num_comments ?? 0,
                        createdAt: item.created_at ?? null,
                        deployedAt: item.deployed_at ?? null,
                    }))
                    .sort((a, b) => b.number - a.number),
            };
        }
        case 'account_deploy_request': {
            const [organization, database] = names(args, 'organization', 'database');
            const number = args.number;
            if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 1)
                throw new ValidationError('Invalid deploy request number');
            const base = [
                'organizations',
                organization,
                'databases',
                database,
                'deploy-requests',
                number,
            ] as const;
            const [request, operations] = await Promise.all([
                client.get<{
                    number: number;
                    branch: string;
                    into_branch: string;
                    state: string;
                    deployment_state?: string;
                    approved?: boolean;
                    notes?: string;
                    actor?: {display_name?: string};
                    created_at?: string;
                    deployed_at?: string | null;
                    deployment?: {deploy_check_errors?: string | null};
                }>(apiPath(...base), {permission: 'read_deploy_request'}),
                optional(() =>
                    client.list<{
                        keyspace_name?: string;
                        table_name?: string;
                        operation_name?: string;
                        ddl_statement?: string;
                        state?: string;
                        can_drop_data?: boolean;
                        progress_percentage?: number | null;
                    }>(apiPath(...base, 'operations'), {permission: 'read_deploy_request'}),
                ),
            ]);
            return {
                deployRequest: {
                    number: request.number,
                    branch: request.branch,
                    intoBranch: request.into_branch,
                    state: request.state,
                    deploymentState: request.deployment_state ?? null,
                    approved: request.approved ?? false,
                    notes: request.notes ?? '',
                    author: request.actor?.display_name ?? null,
                    createdAt: request.created_at ?? null,
                    deployedAt: request.deployed_at ?? null,
                    checkErrors: request.deployment?.deploy_check_errors ?? null,
                },
                operations: operations.available
                    ? {
                          available: true,
                          operations: operations.value.map((operation) => ({
                              keyspace: operation.keyspace_name ?? null,
                              table: operation.table_name ?? null,
                              operation: operation.operation_name ?? null,
                              ddl: operation.ddl_statement ?? '',
                              state: operation.state ?? null,
                              canDropData: operation.can_drop_data ?? false,
                              progress: operation.progress_percentage ?? null,
                          })),
                      }
                    : operations,
            };
        }
        case 'account_insights': {
            const [organization, database, branch] = names(
                args,
                'organization',
                'database',
                'branch',
            );
            const period =
                typeof args.period === 'string' && periods.has(args.period) ? args.period : '1d';
            const result = await optional(() =>
                client.get<{
                    data: {
                        fingerprint: string;
                        statement_type?: string;
                        keyspace?: string;
                        normalized_sql?: string;
                        tables?: string[];
                        query_count?: number;
                        error_count?: number;
                        sum_total_duration_millis?: number;
                        sum_total_duration_percent?: number;
                        p50_latency?: number;
                        p99_latency?: number;
                        rows_read_per_returned?: number;
                        last_run_at?: string | null;
                    }[];
                }>(
                    apiPath(
                        'organizations',
                        organization,
                        'databases',
                        database,
                        'branches',
                        branch,
                        'insights',
                    ),
                    {
                        query: {period, sort: 'totalTime', dir: 'desc', per_page: '50'},
                        permission: DATABASE_PERMISSION,
                    },
                ),
            );
            if (!result.available) return result;
            return {
                available: true,
                period,
                queries: (result.value.data ?? []).map((item) => ({
                    fingerprint: item.fingerprint,
                    type: item.statement_type ?? null,
                    keyspace: item.keyspace ?? null,
                    sql: item.normalized_sql ?? '',
                    tables: item.tables ?? [],
                    count: item.query_count ?? 0,
                    errors: item.error_count ?? 0,
                    totalMs: item.sum_total_duration_millis ?? null,
                    totalPercent: item.sum_total_duration_percent ?? null,
                    p50Ms: item.p50_latency ?? null,
                    p99Ms: item.p99_latency ?? null,
                    rowsReadPerReturned: item.rows_read_per_returned ?? null,
                    lastRunAt: item.last_run_at ?? null,
                })),
            };
        }
        case 'account_schema_health': {
            const [organization, database, branch] = names(
                args,
                'organization',
                'database',
                'branch',
            );
            const [recommendations, lint] = await Promise.all([
                optional(() =>
                    client.list<{
                        number: number;
                        title?: string;
                        table_name?: string;
                        keyspace?: string;
                        ddl_statement?: string;
                        recommendation_type?: string;
                        state?: string;
                        created_at?: string;
                    }>(
                        apiPath(
                            'organizations',
                            organization,
                            'databases',
                            database,
                            'schema-recommendations',
                        ),
                        {query: {state: 'open', branch}, permission: DATABASE_PERMISSION},
                    ),
                ),
                optional(() =>
                    client.list<{
                        lint_error?: string;
                        subject_type?: string;
                        keyspace_name?: string;
                        table_name?: string;
                        column_name?: string;
                        error_description?: string;
                        docs_url?: string;
                    }>(
                        apiPath(
                            'organizations',
                            organization,
                            'databases',
                            database,
                            'branches',
                            branch,
                            'schema',
                            'lint',
                        ),
                        {permission: BRANCH_PERMISSION},
                    ),
                ),
            ]);
            return {
                recommendations: recommendations.available
                    ? {
                          available: true,
                          items: recommendations.value.map((item) => ({
                              number: item.number,
                              title: item.title ?? '',
                              type: item.recommendation_type ?? null,
                              keyspace: item.keyspace ?? null,
                              table: item.table_name ?? null,
                              ddl: item.ddl_statement ?? '',
                              createdAt: item.created_at ?? null,
                          })),
                      }
                    : recommendations,
                lint: lint.available
                    ? {
                          available: true,
                          items: lint.value.map((item) => ({
                              code: item.lint_error ?? null,
                              subject: item.subject_type ?? null,
                              keyspace: item.keyspace_name ?? null,
                              table: item.table_name ?? null,
                              column: item.column_name ?? null,
                              description: item.error_description ?? '',
                              docsUrl: item.docs_url ?? null,
                          })),
                      }
                    : lint,
            };
        }
        case 'account_backups': {
            const [organization, database, branch] = names(
                args,
                'organization',
                'database',
                'branch',
            );
            const result = await optional(() =>
                client.list<{
                    id: string;
                    name?: string;
                    state?: string;
                    size?: number;
                    protected?: boolean;
                    created_at?: string;
                    completed_at?: string | null;
                    expires_at?: string | null;
                    backup_policy?: {display_name?: string; name?: string} | null;
                }>(
                    apiPath(
                        'organizations',
                        organization,
                        'databases',
                        database,
                        'branches',
                        branch,
                        'backups',
                    ),
                    {permission: 'read_backups'},
                ),
            );
            if (!result.available) return result;
            return {
                available: true,
                backups: result.value
                    .map((item) => ({
                        name: item.name ?? item.id,
                        state: item.state ?? null,
                        size: item.size ?? null,
                        policy:
                            item.backup_policy?.display_name ?? item.backup_policy?.name ?? null,
                        protected: item.protected ?? false,
                        createdAt: item.created_at ?? null,
                        completedAt: item.completed_at ?? null,
                        expiresAt: item.expires_at ?? null,
                    }))
                    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
            };
        }
        default:
            throw new ValidationError('Unsupported PlanetScale account method');
    }
}
