import {useId, type FormEvent} from 'react';
import {PluginSelect, openUrl, usePluginTranslation} from '@tabularis/plugin-api';
import {AccessTokenForm} from './components/AccessTokenForm';
import {Feedback} from './components/Feedback';
import {useAccountBrowser} from './hooks/useAccountBrowser';
import {roles} from './utils/accountState';
import {dashboardUrl} from './utils/dashboard';
import {submitPluginForm} from './utils/form';
import {stateLabel} from './utils/status';
import {styles} from './styles';

export function AccountWizard({
    onConnected,
    onClose,
    showDescription = true,
}: {
    onConnected?: () => void | Promise<void>;
    onClose: () => void;
    /** The connection setup already introduces the flow above the wizard. */
    showDescription?: boolean;
}) {
    const t = usePluginTranslation('planetscale');
    const id = useId();
    const browser = useAccountBrowser(onConnected);
    const {state} = browser;
    const database = state.databases.find((item) => item.name === state.database);
    const branch = state.branches.find((item) => item.name === state.branch);
    const unsupported = !!database && !database.supported;
    const notReady = !!database && database.supported && !database.ready;
    const ready = !!branch && branch.ready && !state.pending;
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (ready) void browser.importDatabase();
    };

    if (state.imported)
        return (
            <div className="ps-panel ps-account">
                <style>{styles}</style>
                <h3>{t('account.imported', {name: state.imported.name})}</h3>
                <p className="ps-description">{t('account.importedHint')}</p>
                {state.imported.warnings.length > 0 && (
                    <ul className="ps-warnings">
                        {state.imported.warnings.map((warning, index) => (
                            <li key={index}>{warning}</li>
                        ))}
                    </ul>
                )}
                <Feedback error={state.error} />
                <div className="ps-row">
                    <button type="button" className="ps-button ps-button-primary" onClick={onClose}>
                        {t('account.done')}
                    </button>
                </div>
            </div>
        );

    return (
        <div className="ps-panel ps-account">
            <style>{styles}</style>
            {showDescription && <p className="ps-description">{t('account.description')}</p>}
            {state.connected === false && (
                <AccessTokenForm pending={state.pending} onSubmit={browser.connect} />
            )}
            {state.connected && (
                <>
                    <div className="ps-connected">
                        <span className="ps-badge is-ok">
                            <span className="ps-dot is-ok" />
                            {t('account.connected')}
                        </span>
                        <button
                            type="button"
                            className="ps-button ps-button-quiet"
                            disabled={state.pending}
                            onClick={() => void browser.disconnect()}
                        >
                            {t('account.disconnect')}
                        </button>
                    </div>
                    <form className="ps-form" onSubmit={submit}>
                        <div className="ps-columns">
                            <div>
                                <label className="ps-label" htmlFor={`${id}-org`}>
                                    {t('account.organization')}
                                </label>
                                <PluginSelect
                                    id={`${id}-org`}
                                    value={state.organization}
                                    placeholder={t('account.chooseOrganization')}
                                    loading={state.loading === 'organizations'}
                                    loadingLabel={t('loading')}
                                    disabled={state.pending || !state.organizations.length}
                                    onChange={(value) => void browser.selectOrganization(value)}
                                    options={state.organizations.map((org) => ({
                                        value: org.name,
                                        label: org.name,
                                        description: org.plan ?? undefined,
                                    }))}
                                />
                            </div>
                            <div>
                                <label className="ps-label" htmlFor={`${id}-database`}>
                                    {t('account.database')}
                                </label>
                                <PluginSelect
                                    id={`${id}-database`}
                                    value={state.database}
                                    placeholder={t('account.chooseDatabase')}
                                    loading={state.loading === 'databases'}
                                    loadingLabel={t('loading')}
                                    disabled={state.pending || !state.databases.length}
                                    onChange={(value) => void browser.selectDatabase(value)}
                                    options={state.databases.map((item) => ({
                                        value: item.name,
                                        label: item.name,
                                        description: [
                                            item.supported
                                                ? t('account.kind.vitess')
                                                : t('account.kind.postgres'),
                                            item.region,
                                            item.ready ? null : stateLabel(item.state),
                                        ]
                                            .filter(Boolean)
                                            .join(' · '),
                                    }))}
                                />
                            </div>
                        </div>
                        {state.organization &&
                            !state.pending &&
                            !state.error &&
                            state.databases.length === 0 && (
                                <p className="ps-hint">{t('account.noDatabases')}</p>
                            )}
                        {unsupported && (
                            <p role="status" className="ps-feedback">
                                {t('account.postgresUnsupported')}
                            </p>
                        )}
                        {notReady && (
                            <p role="status" className="ps-feedback">
                                {t('account.databaseNotReady')}
                            </p>
                        )}
                        {database?.supported && (
                            <div>
                                <label className="ps-label" htmlFor={`${id}-branch`}>
                                    {t('account.branch')}
                                </label>
                                <PluginSelect
                                    id={`${id}-branch`}
                                    value={state.branch}
                                    placeholder={t('account.chooseBranch')}
                                    loading={state.loading === 'branches'}
                                    loadingLabel={t('loading')}
                                    disabled={state.pending || !state.branches.length}
                                    onChange={browser.selectBranch}
                                    options={state.branches.map((item) => ({
                                        value: item.name,
                                        label: item.name,
                                        description: [
                                            item.production
                                                ? t('branch.production')
                                                : t('branch.development'),
                                            item.parent
                                                ? t('branch.from', {parent: item.parent})
                                                : null,
                                            item.ready ? null : t('branch.notReady'),
                                        ]
                                            .filter(Boolean)
                                            .join(' · '),
                                    }))}
                                />
                            </div>
                        )}
                        {branch && (
                            <fieldset className="ps-choices">
                                <legend>{t('account.role.label')}</legend>
                                {roles.map((role) => (
                                    <label key={role} className="ps-choice">
                                        <input
                                            type="radio"
                                            name={`${id}-role`}
                                            value={role}
                                            checked={state.role === role}
                                            disabled={state.pending}
                                            onChange={() => browser.selectRole(role)}
                                        />
                                        <div>
                                            <strong>{t(`account.role.${role}`)}</strong>
                                            <span>{t(`account.role.${role}Hint`)}</span>
                                        </div>
                                    </label>
                                ))}
                                {branch.production && state.role !== 'reader' && (
                                    <p role="alert" className="ps-feedback is-warning">
                                        {t('account.role.productionWarning')}
                                    </p>
                                )}
                                <p className="ps-hint">
                                    {t('account.role.passwordHint')}{' '}
                                    <button
                                        type="button"
                                        className="ps-link"
                                        onClick={() => {
                                            const url = dashboardUrl(
                                                state.organization,
                                                state.database,
                                                state.branch,
                                                'branch',
                                            );
                                            if (url) void openUrl(url);
                                        }}
                                    >
                                        {t('openDashboard')}
                                    </button>
                                </p>
                            </fieldset>
                        )}
                        <div className="ps-actions">
                            <button
                                type="button"
                                className="ps-button ps-button-quiet"
                                disabled={state.pending}
                                onClick={() => void browser.reload()}
                            >
                                {t('refresh')}
                            </button>
                            <button
                                type="submit"
                                className="ps-button ps-button-primary"
                                disabled={!ready}
                                onClick={submitPluginForm}
                            >
                                {state.loading === 'import'
                                    ? t('account.importing')
                                    : t('account.import')}
                            </button>
                        </div>
                    </form>
                </>
            )}
            <Feedback
                pending={state.pending && state.loading !== 'import' && !state.loading}
                error={state.error}
            />
        </div>
    );
}
