/**
 * Column metadata helpers ported from the Tabularis built-in MySQL driver, so imported
 * PlanetScale tables behave like MySQL tables in the column editor and DDL generator.
 */

export interface ColumnRow {
    name: unknown;
    data_type: unknown;
    column_type: unknown;
    column_key: unknown;
    is_nullable: unknown;
    extra: unknown;
    column_default: unknown;
    character_maximum_length: unknown;
    numeric_precision: unknown;
    numeric_scale: unknown;
    comment: unknown;
}

export interface ServerFlags {
    noBackslashEscapes: boolean;
}

/** information_schema can return VARBINARY columns on MySQL 8; read them as UTF-8. */
export function str(value: unknown): string {
    if (value === null || value === undefined) return '';
    return Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
}

export function optionalStr(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    return str(value);
}

function int(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(str(value));
    return Number.isSafeInteger(number) ? number : null;
}

function isCurrentTimestampDefault(value: string): boolean {
    const lower = value.trim().toLowerCase();
    const paren = lower.indexOf('(');
    const name = (paren === -1 ? lower : lower.slice(0, paren)).trimEnd();
    const rest = paren === -1 ? '' : lower.slice(paren);
    const known = ['current_timestamp', 'now', 'localtime', 'localtimestamp'].includes(name);
    return known && (rest === '' || /^\(\s*\d*\s*\)$/.test(rest));
}

/** Quote a literal the way `SHOW CREATE TABLE` prints a default. */
export function stringLiteral(value: string, noBackslashEscapes: boolean): string {
    if (noBackslashEscapes) return `'${value.replaceAll("'", "''")}'`;
    const escapes: Record<string, string> = {
        '\0': '\\0',
        '\n': '\\n',
        '\r': '\\r',
        '\\': '\\\\',
        "'": "\\'",
        '"': '\\"',
        '\x1a': '\\Z',
    };
    return `'${[...value].map((char) => escapes[char] ?? char).join('')}'`;
}

/** information_schema escapes quotes and backslashes of expression defaults once more. */
function unescapeGeneratedDefault(raw: string): string {
    return raw.replace(/\\(['\\])/g, '$1');
}

/** Rewrite backslash escapes inside single-quoted literals for NO_BACKSLASH_ESCAPES. */
function standardStringLiterals(expression: string): string {
    let output = '';
    for (let index = 0; index < expression.length; index++) {
        const char = expression[index];
        if (char === '`') {
            const close = expression.indexOf('`', index + 1);
            const end = close === -1 ? expression.length : close + 1;
            output += expression.slice(index, end);
            index = end - 1;
        } else if (char === "'") {
            output += "'";
            for (index++; index < expression.length; index++) {
                const inner = expression[index];
                if (inner === '\\' && index + 1 < expression.length) {
                    const escaped = expression[++index];
                    output += escaped === "'" ? "''" : escaped;
                } else if (inner === "'") {
                    if (expression[index + 1] === "'") {
                        output += "''";
                        index++;
                    } else {
                        output += "'";
                        break;
                    }
                } else {
                    output += inner;
                }
            }
        } else {
            output += char;
        }
    }
    return output;
}

/** The column default as SQL that can follow `DEFAULT` in a restated column. */
export function defaultSql(
    raw: string | null,
    extra: string,
    dataType: string,
    flags: ServerFlags,
): string | null {
    if (raw === null) return null;
    const type = dataType.toLowerCase();
    if (extra.toLowerCase().includes('default_generated')) {
        if (isCurrentTimestampDefault(raw)) return raw;
        const expression = unescapeGeneratedDefault(raw);
        return `(${flags.noBackslashEscapes ? standardStringLiterals(expression) : expression})`;
    }
    if ((type === 'timestamp' || type === 'datetime') && isCurrentTimestampDefault(raw)) return raw;
    if (type === 'bit' && raw.startsWith("b'")) return raw;
    return stringLiteral(raw, flags.noBackslashEscapes);
}

export function onUpdate(extra: string): string | null {
    const index = extra.toLowerCase().indexOf('on update ');
    if (index === -1) return null;
    const expression = extra.slice(index + 'on update '.length).trim();
    return expression || null;
}

/** Map one information_schema.columns row to the host's TableColumn shape. */
export function tableColumn(row: ColumnRow, flags: ServerFlags) {
    const rawType = str(row.data_type);
    const columnType = str(row.column_type);
    const enumLike = /^(enum|set)$/i.test(rawType);
    const dataType = enumLike ? columnType : rawType;
    const fullType =
        !enumLike && columnType && columnType.toLowerCase() !== rawType.toLowerCase()
            ? columnType
            : undefined;
    const extra = str(row.extra);
    const isAutoIncrement = /auto_increment/i.test(extra);
    const rawDefault = optionalStr(row.column_default);
    const column: Record<string, unknown> = {
        name: str(row.name),
        data_type: dataType,
        is_pk: str(row.column_key) === 'PRI',
        is_nullable: str(row.is_nullable) === 'YES',
        is_auto_increment: isAutoIncrement,
        is_generated: /\b(VIRTUAL|STORED) GENERATED\b/i.test(extra),
    };
    if (!isAutoIncrement && rawDefault && rawDefault.toLowerCase() !== 'null')
        column.default_value = rawDefault;
    const length = int(row.character_maximum_length);
    if (length !== null) column.character_maximum_length = length;
    const precision = int(row.numeric_precision);
    if (precision !== null) column.numeric_precision = precision;
    const scale = int(row.numeric_scale);
    if (scale !== null) column.numeric_scale = scale;
    const comment = optionalStr(row.comment);
    if (comment) column.comment = comment;
    if (fullType) column.full_type = fullType;
    const sql = isAutoIncrement ? null : defaultSql(rawDefault, extra, dataType, flags);
    if (sql !== null) column.default_sql = sql;
    const update = onUpdate(extra);
    if (update) column.on_update = update;
    return column;
}

export const COLUMN_SELECT = `SELECT table_name AS table_name, column_name AS name, data_type AS data_type,
    column_type AS column_type, column_key AS column_key, is_nullable AS is_nullable, extra AS extra,
    column_default AS column_default, character_maximum_length AS character_maximum_length,
    numeric_precision AS numeric_precision, numeric_scale AS numeric_scale,
    NULLIF(column_comment, '') AS comment
    FROM information_schema.columns`;

export const FOREIGN_KEY_SELECT = `SELECT kcu.table_name AS table_name, kcu.constraint_name AS name,
    kcu.column_name AS column_name, kcu.referenced_table_name AS ref_table,
    kcu.referenced_column_name AS ref_column, rc.update_rule AS on_update,
    rc.delete_rule AS on_delete, kcu.ordinal_position AS seq_in_fk
    FROM information_schema.key_column_usage kcu
    JOIN information_schema.referential_constraints rc
    ON rc.constraint_schema = kcu.table_schema AND rc.constraint_name = kcu.constraint_name
    AND rc.table_name = kcu.table_name`;

export function foreignKey(row: Record<string, unknown>) {
    return {
        name: str(row.name),
        column_name: str(row.column_name),
        ref_table: str(row.ref_table),
        ref_column: str(row.ref_column),
        on_update: optionalStr(row.on_update),
        on_delete: optionalStr(row.on_delete),
        seq_in_fk: int(row.seq_in_fk),
    };
}
