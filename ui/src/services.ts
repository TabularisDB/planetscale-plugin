export const serviceIds = [
    'overview',
    'branches',
    'deployRequests',
    'insights',
    'schema',
    'backups',
] as const;
export type ServiceId = (typeof serviceIds)[number];

/** Icon names understood by the host's native Explorer rows. */
export const serviceIcons: Record<ServiceId, string> = {
    overview: 'overview',
    branches: 'branches',
    deployRequests: 'documents',
    insights: 'realtime',
    schema: 'security',
    backups: 'storage',
};

export function isServiceId(value: unknown): value is ServiceId {
    return typeof value === 'string' && (serviceIds as readonly string[]).includes(value);
}
