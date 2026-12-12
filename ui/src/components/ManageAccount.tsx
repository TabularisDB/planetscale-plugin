import {useState} from 'react';
import {usePluginAccount, usePluginTranslation} from '@tabularis/plugin-api';
import {SERVICE_TOKEN} from '../utils/accountState';
import {AccessTokenForm} from './AccessTokenForm';
import {Feedback} from './Feedback';
import {styles} from '../styles';

/** Store or replace the service token without importing a new connection. */
export function ManageAccount({onConnected}: {onConnected: () => void}) {
    const t = usePluginTranslation('planetscale');
    const account = usePluginAccount('planetscale');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string>();
    return (
        <div className="ps-panel ps-account">
            <style>{styles}</style>
            <p className="ps-description">{t('account.manageDescription')}</p>
            <AccessTokenForm
                pending={pending}
                onSubmit={async (token) => {
                    setPending(true);
                    setError(undefined);
                    try {
                        await account.connect({[SERVICE_TOKEN]: token});
                        // Fail early if the token cannot read the account.
                        await account.call('account_organizations');
                        onConnected();
                    } catch (cause) {
                        setError(cause instanceof Error ? cause.message : t('requestFailed'));
                    } finally {
                        setPending(false);
                    }
                }}
            />
            <Feedback error={error} />
        </div>
    );
}
