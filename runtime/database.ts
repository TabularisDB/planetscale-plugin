import mysql, {type Connection, type FieldPacket} from 'mysql2';
import {parseMysqlJson, parseMysqlTabularRows, parseMysqlText} from '@tabularis/explain';
import type {Params} from './rpc.js';
import {
    COLUMN_SELECT,
    FOREIGN_KEY_SELECT,
    foreignKey,
    optionalStr,
    str,
    tableColumn,
    type ColumnRow,
    type ServerFlags,
} from './columns.js';
import {buildMutation} from './mutations.js';
import {singleStatement} from './sql.js';
import {executeSql} from './sqlPagination.js';
import {identifier, object, text, ValidationError} from './validation.js';

export const databaseMethods = new Set([
    'test_connection',
    'get_databases',
    'get_schemas',
    'get_tables',
    'get_columns',
    'get_indexes',
    'get_foreign_keys',
    'execute_query',
    'explain_query',
    'insert_record',
    'update_record',
    'delete_record',
    'get_views',
    'get_view_definition',
    'get_view_columns',
    'get_routines',
    'get_routine_parameters',
    'get_routine_definition',
    'get_triggers',
    'get_trigger_definition',
    'get_schema_snapshot',
    'get_all_columns_batch',
    'get_all_foreign_keys_batch',
]);

const SYSTEM_DATABASES = new Set(['information_schema', 'mysql', 'performance_schema', 'sys']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

export interface Endpoint {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
    /** TLS with certificate and host name verification. Only loopback hosts may opt out. */
    tls: boolean;
}

/**
 * A saved connection always uses its own endpoint; there is no environment fallback.
 * TLS is mandatory except on loopback addresses with `ssl_mode: "disable"`, which is how
 * a local proxy such as `pscale connect` or a test server is reached.
 */
export function endpoint(params: Params): Endpoint {
    const port = Number(params.port ?? 3306);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new ValidationError('Invalid database port');
    const host = text(params.host, 'host');
    return {
        host,
        port,
        user: text(params.username, 'username'),
        password: text(params.password, 'password'),
        database: text(
            Array.isArray(params.database) ? params.database[0] : params.database,
            'database',
        ),
        tls: !(LOOPBACK_HOSTS.has(host.toLowerCase()) && params.ssl_mode === 'disable'),
    };
}

/**
 * Connection failures get fixed, actionable messages. Driver messages can echo the host
 * or user, and some of them are not meaningful to most people.
 */
export function connectionFailure(error: unknown): Error {
    const code =
        error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;
    const message = error instanceof Error ? error.message : '';
    if (code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_DBACCESS_DENIED_ERROR')
        return new Error(
            'PlanetScale rejected the user name or password. The branch password may have been deleted or may have expired',
        );
    if (code === 'ER_BAD_DB_ERROR') return new Error('The database does not exist on this branch');
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
        return new Error('The database host name could not be resolved');
    if (code === 'ECONNREFUSED') return new Error('The database endpoint refused the connection');
    if (code === 'ETIMEDOUT' || /timeout|timed out/i.test(message))
        return new Error('Connecting to the database timed out');
    if (code === 'HANDSHAKE_NO_SSL_SUPPORT')
        return new Error('The database endpoint does not support TLS');
    if (/certificate|self[- ]signed|altnames|hostname\/ip does not match/i.test(message))
        return new Error(
            'The database endpoint presented a certificate that could not be verified',
        );
    return new Error('Could not connect to the PlanetScale database');
}

// One object, so mysql2 reuses the secure context it builds from it.
const tlsOptions = {rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2'};

export function connect(
    target: Endpoint,
    options: {multipleStatements?: boolean} = {},
): Promise<Connection> {
    return new Promise((resolve, reject) => {
        const connection = mysql.createConnection({
            host: target.host,
            port: target.port,
            user: target.user,
            password: target.password,
            database: target.database,
            ssl: target.tls ? tlsOptions : undefined,
            // Without TLS, caching_sha2_password needs the server's RSA key. That is only
            // allowed on loopback, where no network path can substitute the key.
            allowPublicKeyRetrieval: !target.tls,
            connectTimeout: 15000,
            dateStrings: true,
            supportBigNumbers: true,
            multipleStatements: options.multipleStatements ?? false,
            connectAttributes: {program_name: 'Tabularis'},
        });
        // A failed or dropped connection still emits 'error'; keep it from crashing the process.
        connection.on('error', () => undefined);
        connection.connect((error) => {
            if (!error) return resolve(connection);
            connection.destroy();
            reject(connectionFailure(error));
        });
    });
}

/** End the session politely, but never wait on a connection that is already gone. */
export function close(connection: Connection): Promise<void> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            connection.destroy();
            resolve();
        }, 2000);
        try {
            connection.end(() => {
                clearTimeout(timer);
                resolve();
            });
        } catch {
            clearTimeout(timer);
            connection.destroy();
            resolve();
        }
    });
}

const socketOf = (connection: Connection) =>
    (connection as unknown as {stream?: {destroy(): void}}).stream;

const within = <T>(promise: Promise<T>, ms: number) =>
    Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
    ]);

/**
 * Stop a running statement. `KILL QUERY` from a second session stops it on the server
 * where that is allowed; dropping the socket then releases the request either way.
 */
export async function interrupt(
    connection: Connection,
    target: Endpoint,
    kill: boolean,
): Promise<void> {
    const threadId = Number(connection.threadId);
    if (kill && Number.isSafeInteger(threadId) && threadId > 0) {
        try {
            const killer = await within(connect(target), 5000);
            try {
                await within(query(killer, `KILL QUERY ${threadId}`), 5000);
            } finally {
                await close(killer);
            }
        } catch {
            // Best effort: closing the socket below still ends the request.
        }
    }
    socketOf(connection)?.destroy();
}

export function query<T = Record<string, unknown>>(
    connection: Connection,
    sql: string,
    values: unknown[] = [],
): Promise<T[]> {
    return new Promise((resolve, reject) => {
        connection.query({sql, values}, (error, rows) =>
            error ? reject(error) : resolve(rows as T[]),
        );
    });
}

function queryArrays(
    connection: Connection,
    sql: string,
    values: unknown[] = [],
): Promise<{rows: unknown[][]; fields: FieldPacket[]}> {
    return new Promise((resolve, reject) => {
        connection.query({sql, values, rowsAsArray: true}, (error, rows, fields) =>
            error
                ? reject(error)
                : resolve({rows: rows as unknown[][], fields: (fields ?? []) as FieldPacket[]}),
        );
    });
}

export async function database(
    method: string,
    args: Params,
    signal?: AbortSignal,
): Promise<unknown> {
    if (!databaseMethods.has(method)) throw new Error(`Method not found: ${method}`);
    const target = endpoint(object(args.params ?? {}, 'connection'));
    if (signal?.aborted) throw new Error('Request cancelled');
    const connection = await connect(target, {multipleStatements: method === 'execute_query'});
    let stopping: Promise<void> | undefined;
    const stop = () =>
        (stopping ??= interrupt(
            connection,
            target,
            method === 'execute_query' || method === 'explain_query',
        ));
    const cancelled = () =>
        new Error(
            method === 'execute_query'
                ? 'Query cancelled; statements may have committed'
                : 'Request cancelled',
        );
    signal?.addEventListener('abort', stop, {once: true});
    try {
        const schema =
            typeof args.schema === 'string' && args.schema ? args.schema : target.database;
        const result = await run(connection, method, args, schema, target.database, stop);
        if (signal?.aborted) throw cancelled();
        return result;
    } catch (error) {
        throw signal?.aborted ? cancelled() : error;
    } finally {
        signal?.removeEventListener('abort', stop);
        await stopping;
        await close(connection);
    }
}

async function serverFlags(connection: Connection): Promise<ServerFlags> {
    const [row] = await query(connection, 'SELECT @@sql_mode AS sql_mode');
    return {noBackslashEscapes: /(^|,)NO_BACKSLASH_ESCAPES(,|$)/i.test(str(row?.sql_mode))};
}

async function columns(connection: Connection, schema: string, table?: string) {
    const flags = await serverFlags(connection);
    const rows = await query<ColumnRow & {table_name: unknown}>(
        connection,
        `${COLUMN_SELECT} WHERE table_schema = ?${table === undefined ? '' : ' AND table_name = ?'} ORDER BY table_name, ordinal_position`,
        table === undefined ? [schema] : [schema, table],
    );
    return rows.map((row) => ({table: str(row.table_name), column: tableColumn(row, flags)}));
}

async function foreignKeys(connection: Connection, schema: string, table?: string) {
    const rows = await query(
        connection,
        `${FOREIGN_KEY_SELECT} WHERE kcu.table_schema = ? AND rc.constraint_schema = ?${table === undefined ? '' : ' AND kcu.table_name = ?'} AND kcu.referenced_table_name IS NOT NULL ORDER BY kcu.table_name, kcu.constraint_name, kcu.ordinal_position`,
        table === undefined ? [schema, schema] : [schema, schema, table],
    );
    return rows.map((row) => ({table: str(row.table_name), key: foreignKey(row)}));
}

async function tables(connection: Connection, schema: string): Promise<string[]> {
    return (
        await query(
            connection,
            "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ? AND table_type IN ('BASE TABLE', 'SYSTEM VERSIONED') ORDER BY table_name",
            [schema],
        )
    ).map((row) => str(row.name));
}

function group<I extends {table: string}, T>(
    names: string[],
    items: I[],
    pick: (item: I) => T,
): Map<string, T[]> {
    const grouped = new Map<string, T[]>(names.map((name) => [name, []]));
    for (const item of items) grouped.get(item.table)?.push(pick(item));
    return grouped;
}

async function useDatabase(connection: Connection, schema: string, current: string) {
    if (schema !== current) await query(connection, `USE ${identifier(schema)}`);
}

async function explain(connection: Connection, sql: string, analyze: boolean) {
    const statement = singleStatement(sql) ?? sql;
    const [version] = await query(connection, 'SELECT VERSION() AS version');
    const [major = 0, minor = 0, patch = 0] = (str(version?.version).match(/\d+/g) ?? []).map(
        Number,
    );
    const analyzable = major > 8 || (major === 8 && (minor > 0 || patch >= 18));
    if (analyze && analyzable) {
        try {
            const {rows} = await queryArrays(connection, `EXPLAIN ANALYZE ${statement}`);
            const payload = rows.map((row) => str(row[0])).join('\n');
            if (payload.trim()) return {...parseMysqlText(payload), original_query: statement};
        } catch {
            // Fall through to the estimated plan, as the built-in MySQL driver does.
        }
    }
    try {
        const {rows} = await queryArrays(connection, `EXPLAIN FORMAT=JSON ${statement}`);
        const raw = str(rows[0]?.[0]);
        if (/"query_block"\s*:/.test(raw))
            return {...parseMysqlJson(raw), original_query: statement};
    } catch {
        // Vitess and older servers may refuse FORMAT=JSON; the tabular form always works.
    }
    const rows = await query(connection, `EXPLAIN ${statement}`);
    const number = (value: unknown) =>
        value === null || value === undefined || value === '' ? null : Number(str(value));
    return {
        ...parseMysqlTabularRows(
            rows.map((row) => ({
                select_type: str(row.select_type),
                table: optionalStr(row.table),
                access_type: optionalStr(row.type),
                possible_keys: optionalStr(row.possible_keys),
                key: optionalStr(row.key),
                rows: number(row.rows),
                filtered: number(row.filtered),
                extra: optionalStr(row.Extra),
            })),
        ),
        original_query: statement,
    };
}

async function run(
    connection: Connection,
    method: string,
    args: Params,
    schema: string,
    current: string,
    stop: () => Promise<void>,
): Promise<unknown> {
    switch (method) {
        case 'test_connection':
            await query(connection, 'SELECT 1');
            return {success: true};
        case 'get_databases':
            return (await queryArrays(connection, 'SHOW DATABASES')).rows
                .map((row) => str(row[0]))
                .filter(
                    (name) => !SYSTEM_DATABASES.has(name.toLowerCase()) && !name.startsWith('_vt'),
                );
        case 'get_schemas':
            return [];
        case 'get_tables':
            return (
                await query(
                    connection,
                    "SELECT table_name AS name, NULLIF(table_comment, '') AS comment FROM information_schema.tables WHERE table_schema = ? AND table_type IN ('BASE TABLE', 'SYSTEM VERSIONED') ORDER BY table_name",
                    [schema],
                )
            ).map((row) => ({name: str(row.name), comment: optionalStr(row.comment)}));
        case 'get_columns':
            return (await columns(connection, schema, text(args.table, 'table'))).map(
                (item) => item.column,
            );
        case 'get_view_columns':
            return (await columns(connection, schema, text(args.view_name, 'view_name'))).map(
                (item) => item.column,
            );
        case 'get_foreign_keys':
            return (await foreignKeys(connection, schema, text(args.table, 'table'))).map(
                (item) => item.key,
            );
        case 'get_indexes': {
            const table = text(args.table, 'table');
            const select = (expression: boolean) =>
                query(
                    connection,
                    `SELECT index_name AS name, column_name AS column_name, non_unique AS non_unique,
                    seq_in_index AS seq_in_index${expression ? ', expression AS expression' : ''}
                    FROM information_schema.statistics WHERE table_schema = ? AND table_name = ?
                    ORDER BY index_name, seq_in_index`,
                    [schema, table],
                );
            // STATISTICS.EXPRESSION (functional indexes) exists from MySQL 8.0.13.
            const rows = await select(true).catch(() => select(false));
            return rows.map((row) => {
                const column = optionalStr(row.column_name);
                const expression = optionalStr(row.expression);
                const isExpression = column === null && expression !== null;
                return {
                    name: str(row.name),
                    column_name: isExpression ? expression : (column ?? ''),
                    is_unique: Number(str(row.non_unique)) === 0,
                    is_primary: str(row.name) === 'PRIMARY',
                    seq_in_index: Number(str(row.seq_in_index)) || 0,
                    is_expression: isExpression,
                };
            });
        }
        case 'get_views':
            return (
                await query(
                    connection,
                    'SELECT table_name AS name FROM information_schema.views WHERE table_schema = ? ORDER BY table_name',
                    [schema],
                )
            ).map((row) => ({name: str(row.name), definition: null}));
        case 'get_view_definition': {
            const {rows} = await queryArrays(
                connection,
                `SHOW CREATE VIEW ${identifier(schema)}.${identifier(text(args.view_name, 'view_name'))}`,
            );
            return str(rows[0]?.[1]);
        }
        case 'get_routines':
            return (
                await query(
                    connection,
                    'SELECT routine_name AS name, routine_type AS routine_type, routine_definition AS definition FROM information_schema.routines WHERE routine_schema = ? ORDER BY routine_name',
                    [schema],
                )
            ).map((row) => ({
                name: str(row.name),
                routine_type: str(row.routine_type),
                definition: optionalStr(row.definition),
            }));
        case 'get_routine_parameters': {
            const routine = text(args.routine_name, 'routine_name');
            const [info] = await query(
                connection,
                'SELECT data_type AS data_type, routine_type AS routine_type FROM information_schema.routines WHERE routine_schema = ? AND routine_name = ?',
                [schema, routine],
            );
            const parameters: Record<string, unknown>[] = [];
            if (info && str(info.routine_type) === 'FUNCTION' && str(info.data_type))
                parameters.push({
                    name: '',
                    data_type: str(info.data_type),
                    mode: 'OUT',
                    ordinal_position: 0,
                });
            const rows = await query(
                connection,
                'SELECT parameter_name AS name, data_type AS data_type, parameter_mode AS mode, ordinal_position AS ordinal_position FROM information_schema.parameters WHERE specific_schema = ? AND specific_name = ? AND ordinal_position >= 1 ORDER BY ordinal_position',
                [schema, routine],
            );
            for (const row of rows)
                parameters.push({
                    name: str(row.name),
                    data_type: str(row.data_type),
                    mode: str(row.mode),
                    ordinal_position: Number(str(row.ordinal_position)) || 0,
                });
            return parameters;
        }
        case 'get_routine_definition': {
            const kind =
                String(args.routine_type ?? '').toUpperCase() === 'FUNCTION'
                    ? 'FUNCTION'
                    : 'PROCEDURE';
            const {rows} = await queryArrays(
                connection,
                `SHOW CREATE ${kind} ${identifier(schema)}.${identifier(text(args.routine_name, 'routine_name'))}`,
            );
            return str(rows[0]?.[2]);
        }
        case 'get_triggers':
            return (
                await query(
                    connection,
                    'SELECT trigger_name AS name, event_object_table AS table_name, event_manipulation AS event, action_timing AS timing FROM information_schema.triggers WHERE trigger_schema = ? ORDER BY trigger_name',
                    [schema],
                )
            ).map((row) => ({
                name: str(row.name),
                table_name: str(row.table_name),
                event: str(row.event),
                timing: str(row.timing),
                definition: null,
            }));
        case 'get_trigger_definition': {
            const {rows} = await queryArrays(
                connection,
                `SHOW CREATE TRIGGER ${identifier(schema)}.${identifier(text(args.trigger_name, 'trigger_name'))}`,
            );
            if (!rows.length) throw new Error('Trigger not found');
            return str(rows[0][2]);
        }
        case 'get_schema_snapshot':
        case 'get_all_columns_batch':
        case 'get_all_foreign_keys_batch': {
            const names = await tables(connection, schema);
            const columnMap =
                method === 'get_all_foreign_keys_batch'
                    ? new Map<string, unknown[]>()
                    : group<{table: string; column: unknown}, unknown>(
                          names,
                          await columns(connection, schema),
                          (item) => item.column,
                      );
            const keyMap =
                method === 'get_all_columns_batch'
                    ? new Map<string, unknown[]>()
                    : group<{table: string; key: unknown}, unknown>(
                          names,
                          await foreignKeys(connection, schema),
                          (item) => item.key,
                      );
            if (method === 'get_schema_snapshot')
                return names.map((name) => ({
                    name,
                    columns: columnMap.get(name) ?? [],
                    foreign_keys: keyMap.get(name) ?? [],
                }));
            const source = method === 'get_all_columns_batch' ? columnMap : keyMap;
            return Object.fromEntries(names.map((name) => [name, source.get(name) ?? []]));
        }
        case 'insert_record':
        case 'update_record':
        case 'delete_record': {
            const {sql, values} = await buildMutation(method, args, schema);
            const result = (await query(connection, sql, values)) as unknown as {
                affectedRows?: number;
            };
            return result.affectedRows ?? 0;
        }
        case 'explain_query':
            await useDatabase(connection, schema, current);
            return explain(connection, text(args.query, 'query'), args.analyze === true);
        case 'execute_query':
            await useDatabase(connection, schema, current);
            return executeSql(connection, text(args.query, 'query'), args.limit, args.page, stop);
        default:
            throw new Error(`Method not found: ${method}`);
    }
}
