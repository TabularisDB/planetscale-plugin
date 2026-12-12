import {useEffect} from 'react';
import {usePluginRpc, usePluginTranslation} from '@tabularis/plugin-api';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {useTask} from '../hooks/useTask';
import {stateLabel} from '../utils/status';
import {RefreshButton} from './RefreshButton';
import type {Bound, Optional} from './types';
import {Unavailable} from './Unavailable';
import {useServiceData} from './useServiceData';

interface OverviewData {
    database: {
        name: string;
        state: string | null;
        ready: boolean;
        plan: string | null;
        region: string | null;
        branches: number | null;
        sharded: boolean;
        requireApproval: boolean;
        openRecommendations: number | null;
    };
    branch: Optional<{
        name: string;
        production: boolean;
        state: string | null;
        ready: boolean;
        safeMigrations: boolean;
        parent: string | null;
        clusterSize: string | null;
    }>;
    keyspaces: Optional<{
        keyspaces: {
            name: string;
            sharded: boolean;
            shards: number | null;
            replicas: number | null;
            clusterSize: string | null;
            ready: boolean | null;
        }[];
    }>;
}
interface Status {
    currentDatabase: string | null;
    user: string | null;
    version: string | null;
}

export function Overview({connectionId, bound}: {connectionId: string; bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const overview = useServiceData<OverviewData>(bound, 'account_overview');
    const {call} = usePluginRpc('planetscale', connectionId);
    const status = useTask<Status>();
    const {run} = status;
    useEffect(() => {
        void Promise.resolve().then(() => run(() => call<Status>('planetscale_status')));
    }, [call, run]);
    const data = overview.data;
    const binding = bound.binding;
    const yes = (value: boolean) => (value ? t('yes') : t('no'));
    return (
        <>
            <Feedback pending={overview.pending} error={overview.error} />
            {data && (
                <>
                    <dl className="ps-summary">
                        <div>
                            <dt>{t('overview.state')}</dt>
                            <dd>
                                <span
                                    className={`ps-badge ${data.database.ready ? 'is-ok' : 'is-warning'}`}
                                >
                                    {stateLabel(data.database.state)}
                                </span>
                            </dd>
                        </div>
                        <div>
                            <dt>{t('overview.region')}</dt>
                            <dd>{data.database.region ?? '—'}</dd>
                        </div>
                        <div>
                            <dt>{t('binding.branch')}</dt>
                            <dd>
                                {binding?.branch ?? '—'}{' '}
                                {binding?.production && (
                                    <span className="ps-badge is-warning">
                                        {t('branch.production')}
                                    </span>
                                )}
                            </dd>
                        </div>
                        <div>
                            <dt>{t('binding.role')}</dt>
                            <dd>{binding?.role ? t(`account.role.${binding.role}`) : '—'}</dd>
                        </div>
                    </dl>
                    <PanelSection
                        title={t('overview.database')}
                        actions={
                            <RefreshButton
                                pending={overview.pending}
                                onClick={() => void overview.load()}
                            />
                        }
                    >
                        <dl className="ps-meta">
                            <div>
                                <dt>{t('binding.database')}</dt>
                                <dd>{data.database.name}</dd>
                            </div>
                            <div>
                                <dt>{t('overview.branches')}</dt>
                                <dd>{data.database.branches ?? '—'}</dd>
                            </div>
                            <div>
                                <dt>{t('overview.sharded')}</dt>
                                <dd>{yes(data.database.sharded)}</dd>
                            </div>
                            <div>
                                <dt>{t('overview.requireApproval')}</dt>
                                <dd>{yes(data.database.requireApproval)}</dd>
                            </div>
                            <div>
                                <dt>{t('overview.recommendations')}</dt>
                                <dd>{data.database.openRecommendations ?? '—'}</dd>
                            </div>
                        </dl>
                    </PanelSection>
                    <PanelSection title={t('overview.branch')} hint={t('overview.branchHint')}>
                        {data.branch.available ? (
                            <dl className="ps-meta">
                                <div>
                                    <dt>{t('overview.state')}</dt>
                                    <dd>{stateLabel(data.branch.state)}</dd>
                                </div>
                                <div>
                                    <dt>{t('overview.parent')}</dt>
                                    <dd>{data.branch.parent ?? '—'}</dd>
                                </div>
                                <div>
                                    <dt>{t('overview.safeMigrations')}</dt>
                                    <dd>{yes(data.branch.safeMigrations)}</dd>
                                </div>
                                <div>
                                    <dt>{t('overview.clusterSize')}</dt>
                                    <dd>{data.branch.clusterSize ?? '—'}</dd>
                                </div>
                            </dl>
                        ) : (
                            <Unavailable reason={data.branch.reason} />
                        )}
                    </PanelSection>
                    <PanelSection
                        title={t('overview.keyspaces')}
                        hint={t('overview.keyspacesHint')}
                    >
                        {data.keyspaces.available ? (
                            data.keyspaces.keyspaces.length ? (
                                <ul className="ps-list">
                                    {data.keyspaces.keyspaces.map((keyspace) => (
                                        <li key={keyspace.name}>
                                            <span
                                                className={`ps-dot ${keyspace.ready === false ? 'is-warning' : 'is-ok'}`}
                                            />
                                            <span className="ps-grow">
                                                <code>{keyspace.name}</code>
                                            </span>
                                            <span className="ps-badge">
                                                {keyspace.sharded
                                                    ? t('overview.shards', {
                                                          count: keyspace.shards ?? 0,
                                                      })
                                                    : t('overview.unsharded')}
                                            </span>
                                            {keyspace.clusterSize && (
                                                <span className="ps-badge">
                                                    {keyspace.clusterSize}
                                                </span>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="ps-hint">{t('overview.noKeyspaces')}</p>
                            )
                        ) : (
                            <Unavailable reason={data.keyspaces.reason} />
                        )}
                    </PanelSection>
                </>
            )}
            <PanelSection title={t('overview.connection')} hint={t('overview.connectionHint')}>
                <Feedback pending={status.pending} error={status.error} />
                {status.data && (
                    <dl className="ps-meta">
                        <div>
                            <dt>{t('overview.currentDatabase')}</dt>
                            <dd>{status.data.currentDatabase ?? '—'}</dd>
                        </div>
                        <div>
                            <dt>{t('overview.user')}</dt>
                            <dd>
                                <code>{status.data.user ?? '—'}</code>
                            </dd>
                        </div>
                        <div>
                            <dt>{t('overview.server')}</dt>
                            <dd>{status.data.version ?? '—'}</dd>
                        </div>
                        {binding?.passwordName && (
                            <div>
                                <dt>{t('binding.password')}</dt>
                                <dd>
                                    <code>{binding.passwordName}</code>
                                </dd>
                            </div>
                        )}
                    </dl>
                )}
            </PanelSection>
        </>
    );
}
