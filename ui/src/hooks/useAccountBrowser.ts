import {useCallback, useEffect, useReducer, useRef} from 'react';
import {usePluginAccount} from '@tabularis/plugin-api';
import {errorMessage} from '../utils/data';
import {
    SERVICE_TOKEN,
    initialAccountState,
    selectionReducer,
    type AccountState,
    type BranchSummary,
    type DatabaseSummary,
    type Organization,
    type Role,
} from '../utils/accountState';

/** Each request invalidates older ones, including those still in flight. */
export function useAccountBrowser(onImported?: () => void | Promise<void>) {
    const account = usePluginAccount('planetscale');
    const {secretFields, call, connect: store, disconnect: forget, importConnection} = account;
    const [state, patch] = useReducer(selectionReducer, initialAccountState);
    const epoch = useRef(0);
    const mounted = useRef(true);
    const run = useCallback(
        async (
            operation: (current: () => boolean) => Promise<Partial<AccountState>>,
            loading?: AccountState['loading'],
        ) => {
            const request = ++epoch.current;
            const current = () => mounted.current && epoch.current === request;
            patch({pending: true, loading, error: undefined});
            try {
                const update = await operation(current);
                if (current()) patch(update);
            } catch (cause) {
                if (current()) patch({error: errorMessage(cause, 'Request failed')});
            } finally {
                if (current()) patch({pending: false, loading: undefined});
            }
        },
        [],
    );
    const databasesOf = useCallback(
        async (organization: string): Promise<Partial<AccountState>> => {
            const {databases} = await call<{databases: DatabaseSummary[]}>('account_databases', {
                organization,
            });
            return {organization, databases};
        },
        [call],
    );
    /** List organizations; a single one is selected right away. */
    const organizations = useCallback(async (): Promise<Partial<AccountState>> => {
        const {organizations: list} = await call<{organizations: Organization[]}>(
            'account_organizations',
        );
        const update = {...initialAccountState, connected: true, organizations: list};
        return list.length === 1 ? {...update, ...(await databasesOf(list[0].name))} : update;
    }, [call, databasesOf]);
    const reload = useCallback(
        () =>
            run(async (current) => {
                if (!(await secretFields()).includes(SERVICE_TOKEN))
                    return {...initialAccountState, connected: false};
                if (current()) patch({connected: true});
                return organizations();
            }, 'organizations'),
        [organizations, run, secretFields],
    );
    useEffect(() => {
        mounted.current = true;
        void Promise.resolve().then(reload);
        return () => {
            mounted.current = false;
            epoch.current += 1;
        };
    }, [reload]);
    const connect = useCallback(
        (token: string) =>
            run(async (current) => {
                await store({[SERVICE_TOKEN]: token});
                // The token is stored even if listing organizations is then refused.
                if (current()) patch({connected: true});
                return organizations();
            }, 'organizations'),
        [organizations, run, store],
    );
    const disconnect = useCallback(
        () =>
            run(async () => {
                await forget();
                return {...initialAccountState, connected: false};
            }),
        [forget, run],
    );
    const selectOrganization = useCallback(
        (organization: string) => {
            patch({organization});
            if (!organization) return Promise.resolve();
            return run(() => databasesOf(organization), 'databases');
        },
        [databasesOf, run],
    );
    const selectDatabase = useCallback(
        (database: string) => {
            patch({database});
            const {organization} = state;
            const selected = state.databases.find((item) => item.name === database);
            if (!database || !selected?.supported) return Promise.resolve();
            return run(async () => {
                const {branches} = await call<{branches: BranchSummary[]}>('account_branches', {
                    organization,
                    database,
                });
                const preferred =
                    branches.find((branch) => branch.name === selected.defaultBranch) ??
                    branches[0];
                return {database, branches, ...(preferred ? {branch: preferred.name} : {})};
            }, 'branches');
        },
        [call, run, state],
    );
    const importDatabase = useCallback(() => {
        const {organization, database, branch, role} = state;
        return run(async (current) => {
            const imported = await importConnection({organization, database, branch, role});
            // A refresh failure must not invite a second import of a saved connection.
            if (current()) {
                patch({imported});
                await onImported?.();
            }
            return {imported};
        }, 'import');
    }, [importConnection, onImported, run, state]);
    return {
        state,
        reload,
        connect,
        disconnect,
        selectOrganization,
        selectDatabase,
        selectBranch: (branch: string) => patch({branch}),
        selectRole: (role: Role) => patch({role}),
        importDatabase,
    };
}
