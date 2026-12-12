import {usePluginTranslation} from '@tabularis/plugin-api';
import {AccountWizard} from './AccountWizard';
import {Feedback} from './components/Feedback';
import {useBinding} from './hooks/useBinding';
import {PlanetScaleMark} from './PlanetScaleMark';
import {styles} from './styles';

/** PlanetScale owns sign-in and branch selection, instead of a raw host/user/password form. */
export function ConnectionSetup({
    connectionId,
    isEditing,
    onConnectionCreated,
    onClose,
}: {
    connectionId: string | null;
    isEditing: boolean;
    onConnectionCreated: () => void | Promise<void>;
    onClose: () => void;
}) {
    const t = usePluginTranslation('planetscale');
    return (
        <div className="ps-panel">
            <style>{styles}</style>
            <div className="ps-provider-intro">
                <h3>
                    <PlanetScaleMark size={18} />
                    {t('connectionSetup.title')}
                </h3>
                <p className="ps-description">{t('connectionSetup.description')}</p>
            </div>
            {isEditing && connectionId ? (
                <LinkedBranch key={connectionId} connectionId={connectionId} />
            ) : (
                <AccountWizard
                    onConnected={onConnectionCreated}
                    onClose={onClose}
                    showDescription={false}
                />
            )}
        </div>
    );
}

function LinkedBranch({connectionId}: {connectionId: string}) {
    const t = usePluginTranslation('planetscale');
    const bound = useBinding(connectionId);
    const binding = bound.binding;
    return (
        <div className="ps-account">
            <h3>{t('connectionSetup.linkedTitle')}</h3>
            {binding && (
                <dl className="ps-meta">
                    <div>
                        <dt>{t('binding.organization')}</dt>
                        <dd>{binding.organization ?? '—'}</dd>
                    </div>
                    <div>
                        <dt>{t('binding.database')}</dt>
                        <dd>{binding.database ?? '—'}</dd>
                    </div>
                    <div>
                        <dt>{t('binding.branch')}</dt>
                        <dd>
                            {binding.branch ?? '—'}{' '}
                            {binding.production && (
                                <span className="ps-badge is-warning">
                                    {t('branch.production')}
                                </span>
                            )}
                        </dd>
                    </div>
                    <div>
                        <dt>{t('binding.role')}</dt>
                        <dd>{binding.role ? t(`account.role.${binding.role}`) : '—'}</dd>
                    </div>
                    {binding.passwordName && (
                        <div>
                            <dt>{t('binding.password')}</dt>
                            <dd>
                                <code>{binding.passwordName}</code>
                            </dd>
                        </div>
                    )}
                </dl>
            )}
            <p className="ps-hint">{t('connectionSetup.manageHint')}</p>
            <Feedback pending={bound.pending} error={bound.error} />
            {(bound.needsAccount || bound.ready) && (
                <div className="ps-row">
                    <button type="button" className="ps-button" onClick={bound.connectAccount}>
                        {bound.needsAccount
                            ? t('binding.connectAccountAction')
                            : t('connectionSetup.replaceToken')}
                    </button>
                </div>
            )}
        </div>
    );
}
