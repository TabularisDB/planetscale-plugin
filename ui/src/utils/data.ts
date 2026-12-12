export interface GridData {
    columns: string[];
    rows: unknown[][];
}

/** Convert API objects into grid rows with a stable column order. */
export function objectRows(
    rows: ReadonlyArray<Record<string, unknown>>,
    columns?: string[],
): GridData {
    const keys = columns ?? [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return {
        columns: keys,
        rows: rows.map((row) =>
            keys.map((key) => {
                const value = row[key];
                return Array.isArray(value) ? value.join(', ') : (value ?? null);
            }),
        ),
    };
}

export function errorMessage(cause: unknown, fallback: string): string {
    return cause instanceof Error && cause.message ? cause.message : fallback;
}
