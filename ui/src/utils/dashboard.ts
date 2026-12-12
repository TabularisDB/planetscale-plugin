const APP = 'https://app.planetscale.com';
export const SERVICE_TOKEN_DOCS_URL = 'https://planetscale.com/docs/api/service-tokens';
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export type DashboardSection =
    | 'overview'
    | 'branch'
    | 'branches'
    | 'deploy-requests'
    | 'insights'
    | 'backups'
    | 'service-tokens';

const valid = (value: unknown): value is string =>
    typeof value === 'string' && NAME.test(value) && !value.includes('..');

/** Dashboard links are built from validated names only, never from URLs in API data. */
export function dashboardUrl(
    organization: unknown,
    database?: unknown,
    branch?: unknown,
    section: DashboardSection = 'overview',
): string | undefined {
    if (!valid(organization)) return undefined;
    if (section === 'service-tokens') return `${APP}/${organization}/settings/service-tokens`;
    if (!valid(database)) return undefined;
    const root = `${APP}/${organization}/${database}`;
    if (section === 'branch') return valid(branch) ? `${root}/${branch}` : root;
    if (section === 'overview') return root;
    return `${root}/${section}`;
}

export function deployRequestUrl(organization: unknown, database: unknown, number: unknown) {
    const root = dashboardUrl(organization, database, undefined, 'deploy-requests');
    return root && typeof number === 'number' && Number.isSafeInteger(number) && number > 0
        ? `${root}/${number}`
        : undefined;
}
