export type Params = Record<string, unknown>;
export type Handler = (params: Params, signal: AbortSignal) => Promise<unknown>;

/** JSON-RPC 2.0 error codes used by the Tabularis plugin host. */
export const ErrorCode = {
    parse: -32700,
    invalidRequest: -32600,
    methodNotFound: -32601,
    failed: -32000,
} as const;

/**
 * Remove values that may carry credentials before an error leaves the process:
 * connection URIs, PlanetScale service tokens, OAuth tokens and branch passwords.
 */
export function redact(message: string): string {
    return message
        .replace(/mysql:\/\/\S+/gi, '[database URL]')
        .replace(/\b[a-z0-9]{6,64}:pscale_tkn_[A-Za-z0-9_-]+/g, '[service token]')
        .replace(/\bpscale_(?:tkn|oauth)_[A-Za-z0-9_-]+/g, '[service token]')
        .replace(/\bpscale_pw_[A-Za-z0-9_-]+/g, '[password]');
}

function reply(id: unknown, body: {result: unknown} | {error: {code: number; message: string}}) {
    return `${JSON.stringify({jsonrpc: '2.0', id, ...body})}\n`;
}

/** Requests that can still be cancelled, keyed by their serialized JSON-RPC id. */
export type Inflight = Map<string, AbortController>;

/**
 * Handle one newline-delimited JSON-RPC message and return the serialized response line.
 * Notifications (messages without an id) never get a response; `cancel` aborts the
 * request it names.
 */
export async function handleLine(
    line: string,
    handlers: ReadonlyMap<string, Handler>,
    inflight: Inflight = new Map(),
): Promise<string | null> {
    if (!line.trim()) return null;
    let id: unknown = null;
    let code: number = ErrorCode.parse;
    let key: string | undefined;
    try {
        const request: unknown = JSON.parse(line);
        code = ErrorCode.invalidRequest;
        if (
            !request ||
            typeof request !== 'object' ||
            Array.isArray(request) ||
            !('jsonrpc' in request) ||
            request.jsonrpc !== '2.0' ||
            !('method' in request) ||
            typeof request.method !== 'string'
        )
            throw new Error('Invalid JSON-RPC request');
        const params =
            'params' in request &&
            request.params &&
            typeof request.params === 'object' &&
            !Array.isArray(request.params)
                ? (request.params as Params)
                : {};
        if (!('id' in request)) {
            if (request.method === 'cancel' && params.id !== undefined)
                inflight.get(JSON.stringify(params.id))?.abort();
            return null;
        }
        id = request.id;
        const handler = handlers.get(request.method);
        code = ErrorCode.methodNotFound;
        if (!handler) throw new Error(`Method not found: ${request.method}`);
        code = ErrorCode.failed;
        const controller = new AbortController();
        key = JSON.stringify(id);
        inflight.set(key, controller);
        return reply(id, {result: (await handler(params, controller.signal)) ?? null});
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Plugin request failed';
        return reply(id, {error: {code, message: redact(message)}});
    } finally {
        if (key !== undefined) inflight.delete(key);
    }
}
