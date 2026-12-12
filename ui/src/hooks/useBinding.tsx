import {useCallback, useEffect, useReducer, useState} from 'react';
import {
    usePluginAccount,
    usePluginModal,
    usePluginRpc,
    usePluginTranslation,
} from '@tabularis/plugin-api';
import {ManageAccount} from '../components/ManageAccount';
import {errorMessage} from '../utils/data';
import {SERVICE_TOKEN} from '../utils/accountState';

export interface Binding {
    organization: string | null;
    database: string | null;
    branch: string | null;
    production: boolean;
    role: string | null;
    passwordName: string | null;
}
interface Resolution {
    connectionId: string;
    binding?: Binding;
    pending: boolean;
    error?: string;
    needsAccount?: boolean;
}

/**
 * Resolve the connection's organization, database and branch once, then bind every
 * account call to them. The service token never reaches this code; the host adds it to
 * account-scope requests.
 */
export function useBinding(connectionId: string) {
    const t = usePluginTranslation('planetscale');
    const account = usePluginAccount('planetscale');
    const rpc = usePluginRpc('planetscale', connectionId);
    const {openModal, closeModal} = usePluginModal();
    const [revision, reload] = useReducer((value: number) => value + 1, 0);
    const [resolution, setResolution] = useState<Resolution>({connectionId, pending: true});
    useEffect(() => {
        let active = true;
        void Promise.resolve()
            .then(async () => {
                if (active) setResolution({connectionId, pending: true});
                const binding = await rpc.call<Binding>('planetscale_context');
                if (!binding.organization || !binding.database || !binding.branch)
                    throw new Error(t('binding.missing'));
                const stored = (await account.secretFields()).includes(SERVICE_TOKEN);
                if (active)
                    setResolution({
                        connectionId,
                        binding,
                        pending: false,
                        needsAccount: !stored,
                        error: stored ? undefined : t('binding.connectAccount'),
                    });
            })
            .catch((cause: unknown) => {
                if (active)
                    setResolution({
                        connectionId,
                        pending: false,
                        error: errorMessage(cause, t('requestFailed')),
                    });
            });
        return () => {
            active = false;
        };
    }, [account, connectionId, revision, rpc, t]);
    const current = resolution.connectionId === connectionId ? resolution : undefined;
    const bound = current && !current.needsAccount ? current.binding : undefined;
    const scope = bound
        ? {organization: bound.organization, database: bound.database, branch: bound.branch}
        : null;
    const key = scope ? JSON.stringify(scope) : null;
    const call = useCallback(
        <T,>(method: string, args: Record<string, unknown> = {}) =>
            key
                ? account.call<T>(method, {...args, ...(JSON.parse(key) as object)})
                : Promise.reject(new Error(t('binding.connectAccount'))),
        [account, key, t],
    );
    const connectAccount = useCallback(
        () =>
            openModal({
                title: t('account.title'),
                size: 'sm',
                content: (
                    <ManageAccount
                        onConnected={() => {
                            closeModal();
                            reload();
                        }}
                    />
                ),
            }),
        [closeModal, openModal, t],
    );
    return {
        binding: current?.binding,
        ready: !!key,
        call,
        reload,
        connectAccount,
        needsAccount: !!current?.needsAccount,
        pending: !current || current.pending,
        error: current?.error,
    };
}
