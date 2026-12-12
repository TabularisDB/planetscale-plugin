import {ValidationError} from './validation.js';

export const API_ORIGIN = 'https://api.planetscale.com';
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
/** Lists stop after this many pages of 100 items. */
const MAX_PAGES = 10;

/** Messages are fixed text: API bodies can echo tokens or connection details. */
export class ApiError extends Error {
    constructor(
        message: string,
        readonly status?: number,
    ) {
        super(message);
    }
}

const TOKEN_REQUIRED =
    'A PlanetScale service token is required: paste the pscale_tkn_… value, or <token ID>:<token> for an older token';

/**
 * Service tokens are sent as `Bearer pscale_tkn_…`. Older integrations pair the token
 * with its ID as `<id>:<token>`, which the API still accepts as the whole header value.
 */
export function authorization(value: unknown): string {
    if (typeof value !== 'string') throw new ValidationError(TOKEN_REQUIRED);
    const token = value.trim();
    if (/^pscale_tkn_[A-Za-z0-9_-]{16,512}$/.test(token)) return `Bearer ${token}`;
    if (/^[a-z0-9]{6,64}:[A-Za-z0-9_-]{16,512}$/.test(token)) return token;
    throw new ValidationError(TOKEN_REQUIRED);
}

function failure(status: number, permission?: string): ApiError {
    const needs = permission ? ` It needs the ${permission} permission.` : '';
    if (status === 401)
        return new ApiError(
            'The PlanetScale service token is invalid, expired or was deleted',
            status,
        );
    if (status === 403)
        return new ApiError(
            `The PlanetScale service token is not allowed to do this.${needs}`,
            status,
        );
    if (status === 404)
        return new ApiError(
            `PlanetScale did not find this resource, or the service token cannot see it.${needs}`,
            status,
        );
    if (status === 429)
        return new ApiError(
            'The PlanetScale API rate limit was reached; try again in a minute',
            status,
        );
    if (status >= 500)
        return new ApiError(`The PlanetScale API is unavailable (HTTP ${status})`, status);
    return new ApiError(`The PlanetScale API returned HTTP ${status}`, status);
}

export interface RequestOptions {
    query?: Record<string, string>;
    /** Service token permission named in 403 and 404 errors. */
    permission?: string;
}

interface Page<T> {
    data: T[];
    next_page?: number | null;
}

export interface ApiClient {
    get<T>(path: string, options?: RequestOptions): Promise<T>;
    post<T>(path: string, body: unknown, options?: RequestOptions): Promise<T>;
    /** Follow `next_page` up to a bounded number of pages. */
    list<T>(path: string, options?: RequestOptions): Promise<T[]>;
}

/** Build an API path from validated segments; each one is still URL-encoded. */
export function apiPath(...segments: (string | number)[]): string {
    return `/v1/${segments.map((segment) => encodeURIComponent(String(segment))).join('/')}`;
}

export function apiClient(token: unknown, fetcher: typeof fetch = globalThis.fetch): ApiClient {
    const header = authorization(token);
    async function request<T>(
        method: 'GET' | 'POST',
        path: string,
        body: unknown,
        options: RequestOptions = {},
    ): Promise<T> {
        if (!path.startsWith('/v1/')) throw new ApiError('Invalid PlanetScale API path');
        const url = new URL(path, API_ORIGIN);
        for (const [key, value] of Object.entries(options.query ?? {}))
            url.searchParams.set(key, value);
        let response: Response;
        try {
            response = await fetcher(url, {
                method,
                headers: {
                    authorization: header,
                    accept: 'application/json',
                    ...(body === undefined ? {} : {'content-type': 'application/json'}),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
                redirect: 'error',
                signal: AbortSignal.timeout(15000),
            });
        } catch (error) {
            if (error instanceof Error && error.name === 'TimeoutError')
                throw new ApiError('The PlanetScale API request timed out');
            throw new ApiError('The PlanetScale API could not be reached');
        }
        if (!response.ok) {
            await response.body?.cancel().catch(() => undefined);
            throw failure(response.status, options.permission);
        }
        const length = Number(response.headers.get('content-length') ?? 0);
        if (length > MAX_RESPONSE_BYTES)
            throw new ApiError('The PlanetScale API response is too large');
        const text = await response.text();
        if (text.length > MAX_RESPONSE_BYTES)
            throw new ApiError('The PlanetScale API response is too large');
        try {
            return JSON.parse(text) as T;
        } catch {
            throw new ApiError('The PlanetScale API returned invalid JSON');
        }
    }
    return {
        get: (path, options) => request('GET', path, undefined, options),
        post: (path, body, options) => request('POST', path, body, options),
        async list<T>(path: string, options: RequestOptions = {}): Promise<T[]> {
            const items: T[] = [];
            for (let page = 1; page <= MAX_PAGES; page++) {
                const result = await request<Page<T>>('GET', path, undefined, {
                    ...options,
                    query: {...options.query, page: String(page), per_page: '100'},
                });
                if (!Array.isArray(result.data))
                    throw new ApiError('The PlanetScale API returned an unexpected list');
                items.push(...result.data);
                if (!result.next_page) break;
            }
            return items;
        },
    };
}

export type Optional<T> = {value: T; available: true} | {available: false; reason: string};

/** Plan- or permission-dependent endpoints report unavailability instead of failing. */
export async function optional<T>(action: () => Promise<T>): Promise<Optional<T>> {
    try {
        return {value: await action(), available: true};
    } catch (error) {
        if (error instanceof ApiError && error.status === 401) throw error;
        return {
            available: false,
            reason: error instanceof ApiError ? error.message : 'The service is unavailable',
        };
    }
}
