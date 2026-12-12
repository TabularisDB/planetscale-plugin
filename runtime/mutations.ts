import type {Params} from './rpc.js';
import {identifier, text, ValidationError} from './validation.js';
import {writeValue} from './values.js';

function entries(value: unknown, label: string): [string, unknown][] {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new ValidationError(`${label} must be an object`);
    const result = Object.entries(value);
    if (!result.length) throw new ValidationError(`A non-empty ${label} is required`);
    return result;
}

/**
 * Build a parameterized row edit. Key columns match with `<=>`, MySQL's NULL-safe
 * equality, so a NULL in a key column still identifies the row.
 */
export async function buildMutation(
    method: string,
    args: Params,
    database: string,
): Promise<{sql: string; values: unknown[]}> {
    const table = `${identifier(database)}.${identifier(text(args.table, 'table'))}`;
    const write = (value: unknown) => writeValue(value, args.max_blob_size);
    if (method === 'insert_record') {
        const data = entries(args.data, 'record');
        return {
            sql: `INSERT INTO ${table} (${data.map(([key]) => identifier(key)).join(', ')}) VALUES (${data.map(() => '?').join(', ')})`,
            values: await Promise.all(data.map(([, value]) => write(value))),
        };
    }
    const pk = entries(args.pk_map, 'primary key');
    const where = pk.map(([key]) => `${identifier(key)} <=> ?`).join(' AND ');
    const keys = await Promise.all(pk.map(([, value]) => write(value)));
    if (method === 'delete_record')
        return {sql: `DELETE FROM ${table} WHERE ${where}`, values: keys};
    if (method === 'update_record')
        return {
            sql: `UPDATE ${table} SET ${identifier(text(args.col_name, 'col_name'))} = ? WHERE ${where}`,
            values: [await write(args.new_val ?? null), ...keys],
        };
    throw new ValidationError('Unsupported row mutation');
}
