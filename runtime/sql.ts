/** One statement of a script, as seen by a lexer that skips strings and comments. */
export interface Statement {
    /** Offset of the first code character. */
    start: number;
    /** Offset just after the last code character, so trailing comments are excluded. */
    end: number;
    /** Upper-cased keywords and bare identifiers outside any parentheses. */
    words: string[];
    /** Whether the statement starts with a word, rather than `(` or another symbol. */
    startsWithWord: boolean;
    /** MySQL executable comments (`/*! … *\/`) hide code from this lexer. */
    opaque: boolean;
}

const wordStart = /[A-Za-z_]/;
const wordPart = /[A-Za-z0-9_$]/;

/**
 * Split a MySQL script into statements at top-level semicolons. Strings use the default
 * escaping (backslashes and doubled quotes), backticked identifiers doubled backticks.
 * Returns null when a string, identifier or comment is not terminated.
 */
export function splitStatements(sql: string): Statement[] | null {
    const statements: Statement[] = [];
    let current: Statement | null = null;
    let depth = 0;
    const code = (index: number, length = 1) => {
        current ??= {start: index, end: index, words: [], startsWithWord: false, opaque: false};
        current.end = index + length;
    };
    for (let index = 0; index < sql.length;) {
        const char = sql[index];
        const next = sql[index + 1];
        if (/\s/.test(char)) {
            index++;
        } else if (
            char === '#' ||
            (char === '-' && next === '-' && /^\s?$/.test(sql[index + 2] ?? ''))
        ) {
            const newline = sql.indexOf('\n', index);
            index = newline === -1 ? sql.length : newline + 1;
        } else if (char === '/' && next === '*') {
            const close = sql.indexOf('*/', index + 2);
            if (close === -1) return null;
            if (sql[index + 2] === '!') {
                code(index, close + 2 - index);
                current!.opaque = true;
            }
            index = close + 2;
        } else if (char === "'" || char === '"' || char === '`') {
            let cursor = index + 1;
            for (;;) {
                if (cursor >= sql.length) return null;
                if (sql[cursor] === '\\' && char !== '`') {
                    cursor += 2;
                } else if (sql[cursor] === char) {
                    if (sql[cursor + 1] === char) cursor += 2;
                    else break;
                } else {
                    cursor++;
                }
            }
            code(index, cursor + 1 - index);
            index = cursor + 1;
        } else if (char === ';' && depth === 0) {
            if (current) statements.push(current);
            current = null;
            index++;
        } else if (wordStart.test(char)) {
            let cursor = index + 1;
            while (cursor < sql.length && wordPart.test(sql[cursor])) cursor++;
            const isFirst = !current;
            code(index, cursor - index);
            if (isFirst) current!.startsWithWord = true;
            if (depth === 0) current!.words.push(sql.slice(index, cursor).toUpperCase());
            index = cursor;
        } else {
            if (char === '(') depth++;
            else if (char === ')') depth = Math.max(0, depth - 1);
            code(index);
            index++;
        }
    }
    if (current) statements.push(current);
    return statements;
}

/** Top-level words after which an appended LIMIT would be wrong or rejected. */
const unpageable = new Set([
    'LIMIT',
    'INTO',
    'FOR',
    'LOCK',
    'PROCEDURE',
    'INSERT',
    'UPDATE',
    'DELETE',
    'REPLACE',
]);

/**
 * The text of a lone SELECT (or WITH … SELECT) statement that a LIMIT can be appended
 * to, without its trailing semicolon or comments. Anything else returns null and is
 * paged by reading the rows instead.
 */
export function pageableSelect(sql: string): string | null {
    const statements = splitStatements(sql);
    if (!statements || statements.length !== 1) return null;
    const [statement] = statements;
    if (statement.opaque || !statement.startsWithWord) return null;
    const first = statement.words[0];
    if (first !== 'SELECT' && first !== 'WITH') return null;
    if (statement.words.some((word) => unpageable.has(word))) return null;
    return sql.slice(statement.start, statement.end);
}

/** The text of a script that holds exactly one statement, without its terminator. */
export function singleStatement(sql: string): string | null {
    const statements = splitStatements(sql);
    if (!statements || statements.length !== 1) return null;
    return sql.slice(statements[0].start, statements[0].end);
}
