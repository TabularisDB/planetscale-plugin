import type {Params} from './rpc.js';

/** Validation errors carry only fixed text, never user input or remote response bodies. */
export class ValidationError extends Error {}

export function text(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim())
        throw new ValidationError(`${label} must be a non-empty string`);
    return value;
}

/** Quote a MySQL identifier with backticks. */
export function identifier(value: string): string {
    return `\`${value.replaceAll('`', '``')}\``;
}

/** PlanetScale organization, database and branch names, as they appear in API paths. */
export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export function name(value: unknown, label: string): string {
    if (typeof value !== 'string' || !NAME_PATTERN.test(value) || value.includes('..'))
        throw new ValidationError(`Invalid ${label}`);
    return value;
}

export function object(value: unknown, label: string): Params {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ValidationError(`Invalid ${label}`);
    return value as Params;
}

/** Secrets arrive from the host as a flat object of non-empty strings. */
export function stringRecord(value: unknown, label: string): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(object(value, label))) {
        if (typeof entry !== 'string') throw new ValidationError(`Invalid ${label}`);
        result[key] = entry;
    }
    return result;
}

/** A credential: no control characters, bounded length. */
export function secret(value: unknown, label: string, maxLength = 1024): string {
    if (
        typeof value !== 'string' ||
        !value ||
        value.length > maxLength ||
        // eslint-disable-next-line no-control-regex -- control characters are never valid here.
        /[\x00-\x1f\x7f]/.test(value)
    )
        throw new ValidationError(`Invalid ${label}`);
    return value;
}
