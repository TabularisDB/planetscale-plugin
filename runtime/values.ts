import {readFile, stat} from 'node:fs/promises';
import {ValidationError} from './validation.js';

/** Binary cells carry at most this many bytes, like the built-in drivers. */
export const MAX_BLOB_PREVIEW_SIZE = 10240;
const DEFAULT_MAX_BLOB_SIZE = 100 * 1024 * 1024;
/** MySQL protocol column type of BIT columns. */
const MYSQL_TYPE_BIT = 16;

const signatures: [number[], string][] = [
    [[0x89, 0x50, 0x4e, 0x47], 'image/png'],
    [[0xff, 0xd8, 0xff], 'image/jpeg'],
    [[0x47, 0x49, 0x46, 0x38], 'image/gif'],
    [[0x25, 0x50, 0x44, 0x46], 'application/pdf'],
    [[0x50, 0x4b, 0x03, 0x04], 'application/zip'],
    [[0x1f, 0x8b], 'application/gzip'],
];

function mimeType(bytes: Uint8Array): string {
    if (
        bytes.length >= 12 &&
        String.fromCharCode(...bytes.subarray(0, 4)) === 'RIFF' &&
        String.fromCharCode(...bytes.subarray(8, 12)) === 'WEBP'
    )
        return 'image/webp';
    for (const [signature, type] of signatures)
        if (signature.every((byte, index) => bytes[index] === byte)) return type;
    return 'application/octet-stream';
}

/** The host's binary wire format: `BLOB:<total size>:<mime type>:<base64 preview>`. */
export function encodeBlob(bytes: Buffer): string {
    const preview = bytes.subarray(0, MAX_BLOB_PREVIEW_SIZE);
    return `BLOB:${bytes.length}:${mimeType(preview)}:${preview.toString('base64')}`;
}

export interface FieldInfo {
    columnType?: number;
}

/** Convert one decoded mysql2 cell into a JSON value the host can display. */
export function cell(value: unknown, field?: FieldInfo): unknown {
    if (!Buffer.isBuffer(value)) return value;
    if (field?.columnType === MYSQL_TYPE_BIT) {
        if (value.length <= 6) return value.length ? value.readUIntBE(0, value.length) : 0;
        return BigInt(`0x${value.toString('hex')}`).toString();
    }
    return encodeBlob(value);
}

/**
 * Prepare a value from the host for a parameterized write. Binary values arrive in the
 * wire format or as a file reference; JSON values are serialized, because mysql2 would
 * otherwise expand objects into `key = value` lists.
 */
export async function writeValue(value: unknown, maxBlobSize?: unknown): Promise<unknown> {
    const limit =
        typeof maxBlobSize === 'number' && Number.isSafeInteger(maxBlobSize) && maxBlobSize > 0
            ? maxBlobSize
            : DEFAULT_MAX_BLOB_SIZE;
    if (typeof value === 'string') {
        const blob = /^BLOB:(\d+):[^:]*:([A-Za-z0-9+/=]*)$/.exec(value);
        if (blob) {
            const bytes = Buffer.from(blob[2], 'base64');
            if (bytes.length !== Number(blob[1]))
                throw new ValidationError(
                    'This binary value is a truncated preview; load the complete file to change it',
                );
            return bytes;
        }
        const file = /^BLOB_FILE_REF:(\d+):[^:]*:(.+)$/s.exec(value);
        if (file) {
            const info = await stat(file[2]).catch(() => null);
            if (!info?.isFile()) throw new ValidationError('The selected file cannot be read');
            if (info.size > limit)
                throw new ValidationError('The selected file exceeds the maximum BLOB size');
            return readFile(file[2]);
        }
        return value;
    }
    if (value !== null && typeof value === 'object' && !Buffer.isBuffer(value))
        return JSON.stringify(value);
    return value ?? null;
}
