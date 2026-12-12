/** Documentation links from lint findings open only on the PlanetScale website. */
export function docsUrl(value: unknown): string | undefined {
    if (typeof value !== 'string') return undefined;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && url.hostname === 'planetscale.com'
            ? url.href
            : undefined;
    } catch {
        return undefined;
    }
}
