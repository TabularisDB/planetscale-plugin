import type {Params} from './rpc.js';
import {account, roles, SERVICE_TOKEN} from './account.js';
import {database} from './database.js';
import {NAME_PATTERN, object, stringRecord, text, ValidationError} from './validation.js';

const PLUGIN_ID = 'planetscale';
export const connectionMethods = new Set(['planetscale_context', 'planetscale_status']);

function validName(value: string | undefined): string | null {
    return value && NAME_PATTERN.test(value) ? value : null;
}

/** Provider metadata saved with an imported connection. It is not a credential. */
export function binding(secrets: Record<string, string>) {
    const role = secrets.PLANETSCALE_ROLE;
    return {
        organization: validName(secrets.PLANETSCALE_ORGANIZATION),
        database: validName(secrets.PLANETSCALE_DATABASE),
        branch: validName(secrets.PLANETSCALE_BRANCH),
        production: secrets.PLANETSCALE_PRODUCTION === 'true',
        role: role && (roles as readonly string[]).includes(role) ? role : null,
        passwordName: secrets.PLANETSCALE_PASSWORD_NAME ?? null,
    };
}

/**
 * Route a host `extension` request by its trusted context. The host sets `context`; the
 * plugin UI cannot choose another connection's credentials or the account scope.
 */
export async function extension(request: Params, signal?: AbortSignal): Promise<unknown> {
    const context = object(request.context, 'extension context');
    if (context.plugin_id !== PLUGIN_ID)
        throw new ValidationError('A trusted PlanetScale extension context is required');
    const method = text(request.method, 'method');
    const args = object(request.args ?? {}, 'extension arguments');
    if (context.scope === 'account-setup')
        throw new ValidationError('PlanetScale account setup has no pre-connection methods');
    if (context.scope === 'account') {
        if (context.connection_id !== undefined || request.params !== undefined)
            throw new ValidationError('Account scope cannot include a connection');
        const secrets = stringRecord(request.secrets, 'account credentials');
        if (!secrets[SERVICE_TOKEN])
            throw new ValidationError('Connect a PlanetScale account with a service token first');
        return account(method, args, secrets);
    }
    if (typeof context.connection_id !== 'string' || !context.connection_id)
        throw new ValidationError('A trusted PlanetScale connection context is required');
    if (!connectionMethods.has(method))
        throw new ValidationError('Unsupported PlanetScale extension method');
    const params = object(request.params, 'connection');
    if (params.driver !== PLUGIN_ID)
        throw new ValidationError('A PlanetScale connection is required');
    const secrets =
        request.secrets === undefined ? {} : stringRecord(request.secrets, 'connection metadata');
    if (method === 'planetscale_context') return binding(secrets);
    const result = (await database(
        'execute_query',
        {
            params,
            query: 'SELECT DATABASE() AS `database`, CURRENT_USER() AS `user`, VERSION() AS `version`',
        },
        signal,
    )) as {columns: string[]; rows: unknown[][]};
    const row = result.rows[0] ?? [];
    const value = (column: string) => row[result.columns.indexOf(column)] ?? null;
    return {
        ...binding(secrets),
        currentDatabase: value('database'),
        user: value('user'),
        version: value('version'),
    };
}
