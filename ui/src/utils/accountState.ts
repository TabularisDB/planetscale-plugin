import type {PluginAccountImportResult} from '@tabularis/plugin-api';

export const SERVICE_TOKEN = 'PLANETSCALE_SERVICE_TOKEN';
export const roles = ['reader', 'readwriter', 'admin'] as const;
export type Role = (typeof roles)[number];

export interface Organization {
    name: string;
    plan: string | null;
}
export interface DatabaseSummary {
    name: string;
    kind: string;
    supported: boolean;
    state: string | null;
    ready: boolean;
    region: string | null;
    defaultBranch: string | null;
}
export interface BranchSummary {
    name: string;
    production: boolean;
    ready: boolean;
    safeMigrations: boolean;
    parent: string | null;
    region: string | null;
}

export interface AccountState {
    connected: boolean | null;
    pending: boolean;
    loading?: 'organizations' | 'databases' | 'branches' | 'import';
    error?: string;
    organizations: Organization[];
    databases: DatabaseSummary[];
    branches: BranchSummary[];
    organization: string;
    database: string;
    branch: string;
    role: Role;
    imported?: PluginAccountImportResult;
}

export const initialAccountState: AccountState = {
    connected: null,
    pending: false,
    organizations: [],
    databases: [],
    branches: [],
    organization: '',
    database: '',
    branch: '',
    role: 'reader',
};

/** Production branches default to read-only credentials; development branches to read/write. */
export function defaultRole(branch: BranchSummary | undefined): Role {
    return branch && !branch.production ? 'readwriter' : 'reader';
}

/** A new selection resets everything that depends on it, so stale choices cannot be imported. */
export function selectionReducer(state: AccountState, update: Partial<AccountState>): AccountState {
    const next = {...state, ...update};
    if ('organization' in update && update.organization !== state.organization)
        Object.assign(next, {
            databases: update.databases ?? [],
            database: '',
            branches: [],
            branch: '',
            role: 'reader',
        });
    if ('database' in update && update.database !== state.database)
        Object.assign(next, {branches: update.branches ?? [], branch: '', role: 'reader'});
    if ('branch' in update && update.branch !== state.branch && !('role' in update))
        next.role = defaultRole(next.branches.find((branch) => branch.name === update.branch));
    return next;
}
