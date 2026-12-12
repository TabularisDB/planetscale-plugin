import type {Connection, FieldPacket, ResultSetHeader} from 'mysql2';
import {pageableSelect} from './sql.js';
import {cell} from './values.js';

export const MAX_QUERY_ROWS = 10000;
export const MAX_RESULT_BYTES = 8 * 1024 * 1024;
export const QUERY_TIMEOUT_MS = 30000;
const MAX_RESULT_SETS = 128;

interface Page {
    limit: number | null;
    size: number;
    page: number;
    offset: number;
}
export interface Result {
    columns: string[];
    rows: unknown[][];
    affected_rows: number;
    truncated: boolean;
    pagination: {
        page: number;
        page_size: number;
        total_rows: number | null;
        has_more: boolean;
    } | null;
}

function pageOptions(limit: unknown, page: unknown): Page {
    if (
        limit !== undefined &&
        limit !== null &&
        (typeof limit !== 'number' ||
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > MAX_QUERY_ROWS)
    )
        throw new Error(`Query page size must be between 1 and ${MAX_QUERY_ROWS}`);
    if (page !== undefined && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1))
        throw new Error('Query page must be a positive safe integer');
    const size = typeof limit === 'number' ? limit : MAX_QUERY_ROWS;
    const current = typeof page === 'number' ? page : 1;
    const offset = typeof limit === 'number' ? (current - 1) * size : 0;
    if (!Number.isSafeInteger(offset)) throw new Error('Query page offset is too large');
    return {limit: typeof limit === 'number' ? limit : null, size, page: current, offset};
}

/** One result set of a statement, windowed to the requested page while it streams. */
interface Window {
    fields: FieldPacket[] | null;
    seen: number;
    rows: unknown[][];
    truncated: boolean;
    affected: number;
}

/**
 * Stream every result set of `sql` and keep only the rows inside [offset, offset + size).
 * Rows are converted as they arrive, so a large result never sits in memory.
 */
function stream(
    connection: Connection,
    sql: string,
    offset: number,
    size: number,
    pageRequested: boolean,
): Promise<Window[]> {
    return new Promise((resolve, reject) => {
        const windows: Window[] = [];
        let bytes = 0;
        let retained = 0;
        let failure: Error | undefined;
        // mysql2 reports a dropped socket to callback queries only, so watch it here.
        const socket = (connection as unknown as {stream?: NodeJS.EventEmitter}).stream;
        const lost = () => reject(new Error('The connection to the database was lost'));
        socket?.once('close', lost);
        const settle = () => socket?.removeListener('close', lost);
        const query = connection.query({sql, rowsAsArray: true});
        query.on('fields', (fields?: FieldPacket[]) => {
            windows.push({
                fields: fields ?? null,
                seen: 0,
                rows: [],
                truncated: false,
                affected: 0,
            });
        });
        query.on('result', (row: unknown, index?: number) => {
            const window = windows[windows.length - 1];
            if (!window || failure) return;
            if (index === undefined && !Array.isArray(row)) {
                // An OK packet: the statement changed rows instead of returning them.
                window.affected = (row as ResultSetHeader).affectedRows ?? 0;
                return;
            }
            const position = window.seen++;
            if (position < offset || position >= offset + size || window.truncated) return;
            const values = (row as unknown[]).map((value, column) =>
                cell(value, window.fields?.[column]),
            );
            const length = Buffer.byteLength(JSON.stringify(values));
            if (retained >= MAX_QUERY_ROWS || bytes + length > MAX_RESULT_BYTES) {
                if (pageRequested)
                    failure = new Error('Query page exceeds 8 MiB; request a smaller page size');
                window.truncated = true;
                return;
            }
            window.rows.push(values);
            retained++;
            bytes += length;
        });
        query.on('error', (error) => {
            settle();
            reject(error);
        });
        query.on('end', () => {
            settle();
            if (failure) reject(failure);
            else resolve(windows);
        });
    });
}

function pagination(page: Page, hasMore: boolean, total: number | null): Result['pagination'] {
    return page.limit === null
        ? null
        : {page: page.page, page_size: page.size, total_rows: total, has_more: hasMore};
}

/**
 * Run a statement or script. A lone SELECT gets `LIMIT page_size + 1 OFFSET n`, so the
 * server returns one page and the extra row tells whether there is a next one. Anything
 * else is streamed and windowed here, which also keeps every result set of a script.
 */
export async function executeSql(
    connection: Connection,
    sql: string,
    limit: unknown,
    page: unknown,
    interrupt: () => unknown = () => connection.destroy(),
): Promise<Result & {additional_results: Result[]}> {
    const options = pageOptions(limit, page);
    const select = pageableSelect(sql);
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        void interrupt();
    }, QUERY_TIMEOUT_MS);
    const timeout = () => new Error('Query timed out after 30 s; statements may have committed');
    try {
        if (select !== null) {
            const [window = emptyWindow()] = await stream(
                connection,
                `${select}\nLIMIT ${options.size + 1} OFFSET ${options.offset}`,
                0,
                options.size,
                options.limit !== null,
            );
            if (timedOut) throw timeout();
            const hasMore = window.seen > options.size || window.truncated;
            return {
                columns: (window.fields ?? []).map((field) => field.name),
                rows: window.rows,
                affected_rows: 0,
                truncated: hasMore,
                pagination: pagination(options, hasMore, null),
                additional_results: [],
            };
        }
        const windows = await stream(
            connection,
            sql,
            options.offset,
            options.size,
            options.limit !== null,
        );
        if (timedOut) throw timeout();
        if (windows.length > MAX_RESULT_SETS)
            throw new Error(
                `Query completed, but more than ${MAX_RESULT_SETS} result sets cannot be returned; statements may have committed.`,
            );
        const results = windows.map((window): Result => {
            const hasMore = window.seen > options.offset + options.size;
            return {
                columns: (window.fields ?? []).map((field) => field.name),
                rows: window.rows,
                affected_rows: window.fields ? 0 : window.affected,
                truncated: window.truncated || hasMore,
                pagination: window.fields ? pagination(options, hasMore, window.seen) : null,
            };
        });
        const [first = emptyResult(), ...rest] = results;
        return {...first, additional_results: rest};
    } catch (error) {
        throw timedOut ? timeout() : error;
    } finally {
        clearTimeout(timer);
    }
}

function emptyWindow(): Window {
    return {fields: null, seen: 0, rows: [], truncated: false, affected: 0};
}

function emptyResult(): Result {
    return {columns: [], rows: [], affected_rows: 0, truncated: false, pagination: null};
}
