import {useState} from 'react';
import {openUrl, usePluginTranslation} from '@tabularis/plugin-api';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {deployRequestUrl} from '../utils/dashboard';
import {formatDate} from '../utils/format';
import {deploymentTone, stateLabel} from '../utils/status';
import {RefreshButton} from './RefreshButton';
import type {Bound, Optional} from './types';
import {Unavailable} from './Unavailable';
import {useServiceData} from './useServiceData';

type Filter = 'open' | 'closed';
interface DeployRequest {
    number: number;
    branch: string;
    intoBranch: string;
    state: string;
    deploymentState: string | null;
    approved: boolean;
    author: string | null;
    comments: number;
    createdAt: string | null;
    deployedAt: string | null;
}
interface Detail {
    deployRequest: DeployRequest & {notes: string; checkErrors: string | null};
    operations: Optional<{
        operations: {
            keyspace: string | null;
            table: string | null;
            operation: string | null;
            ddl: string;
            state: string | null;
            canDropData: boolean;
            progress: number | null;
        }[];
    }>;
}

export function DeployRequests({bound}: {bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const [filter, setFilter] = useState<Filter>('open');
    const [selected, setSelected] = useState<number>();
    if (selected)
        return (
            <DeployRequestDetail
                bound={bound}
                number={selected}
                onBack={() => setSelected(undefined)}
            />
        );
    return (
        <>
            <div className="ps-row" role="group" aria-label={t('deployRequests.filter')}>
                {(['open', 'closed'] as Filter[]).map((value) => (
                    <button
                        key={value}
                        type="button"
                        className={`ps-button${filter === value ? ' ps-button-primary' : ''}`}
                        aria-pressed={filter === value}
                        onClick={() => setFilter(value)}
                    >
                        {t(`deployRequests.${value}`)}
                    </button>
                ))}
            </div>
            <DeployRequestList key={filter} bound={bound} filter={filter} onSelect={setSelected} />
        </>
    );
}

function DeployRequestList({
    bound,
    filter,
    onSelect,
}: {
    bound: Bound;
    filter: Filter;
    onSelect: (number: number) => void;
}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<Optional<{deployRequests: DeployRequest[]}>>(
        bound,
        'account_deploy_requests',
        {state: filter},
    );
    const data = result.data;
    return (
        <PanelSection
            title={t(`deployRequests.${filter}`)}
            hint={t('deployRequests.hint')}
            actions={<RefreshButton pending={result.pending} onClick={() => void result.load()} />}
        >
            <Feedback pending={result.pending} error={result.error} />
            {data && !data.available && <Unavailable reason={data.reason} />}
            {data?.available &&
                (data.deployRequests.length ? (
                    <ul className="ps-list">
                        {data.deployRequests.map((request) => (
                            <li key={request.number}>
                                <span
                                    className={`ps-dot is-${deploymentTone(request.deploymentState)}`}
                                />
                                <span className="ps-grow">
                                    <button
                                        type="button"
                                        className="ps-link"
                                        onClick={() => onSelect(request.number)}
                                    >
                                        #{request.number} {request.branch} → {request.intoBranch}
                                    </button>
                                    <span className="ps-subtle">
                                        {[request.author, formatDate(request.createdAt)]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                </span>
                                {request.approved && (
                                    <span className="ps-badge is-ok">
                                        {t('deployRequests.approved')}
                                    </span>
                                )}
                                <span
                                    className={`ps-badge is-${deploymentTone(request.deploymentState)}`}
                                >
                                    {stateLabel(request.deploymentState ?? request.state)}
                                </span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="ps-hint">{t('deployRequests.empty')}</p>
                ))}
        </PanelSection>
    );
}

function DeployRequestDetail({
    bound,
    number,
    onBack,
}: {
    bound: Bound;
    number: number;
    onBack: () => void;
}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<Detail>(bound, 'account_deploy_request', {number});
    const data = result.data;
    const request = data?.deployRequest;
    const url = deployRequestUrl(bound.binding?.organization, bound.binding?.database, number);
    return (
        <>
            <div className="ps-row">
                <button type="button" className="ps-button" onClick={onBack}>
                    {t('deployRequests.back')}
                </button>
                <RefreshButton pending={result.pending} onClick={() => void result.load()} />
                {url && (
                    <button type="button" className="ps-link" onClick={() => void openUrl(url)}>
                        {t('deployRequests.openInDashboard')}
                    </button>
                )}
            </div>
            <Feedback pending={result.pending} error={result.error} />
            {request && (
                <>
                    <dl className="ps-summary">
                        <div>
                            <dt>{t('deployRequests.number')}</dt>
                            <dd>#{request.number}</dd>
                        </div>
                        <div>
                            <dt>{t('deployRequests.branches')}</dt>
                            <dd>
                                {request.branch} → {request.intoBranch}
                            </dd>
                        </div>
                        <div>
                            <dt>{t('deployRequests.deployment')}</dt>
                            <dd>
                                <span
                                    className={`ps-badge is-${deploymentTone(request.deploymentState)}`}
                                >
                                    {stateLabel(request.deploymentState ?? request.state)}
                                </span>
                            </dd>
                        </div>
                        <div>
                            <dt>{t('deployRequests.approval')}</dt>
                            <dd>
                                {request.approved
                                    ? t('deployRequests.approved')
                                    : t('deployRequests.notApproved')}
                            </dd>
                        </div>
                    </dl>
                    {request.checkErrors && (
                        <p role="alert" className="ps-feedback is-error">
                            {request.checkErrors}
                        </p>
                    )}
                    {request.notes && (
                        <PanelSection title={t('deployRequests.notes')}>
                            <p className="ps-notes">{request.notes}</p>
                        </PanelSection>
                    )}
                    <PanelSection
                        title={t('deployRequests.operations')}
                        hint={t('deployRequests.operationsHint')}
                    >
                        {data.operations.available ? (
                            data.operations.operations.length ? (
                                data.operations.operations.map((operation, index) => (
                                    <article key={index} className="ps-lint">
                                        <div className="ps-lint-title">
                                            {operation.operation && (
                                                <span className="ps-badge">
                                                    {operation.operation}
                                                </span>
                                            )}
                                            <strong>
                                                {[operation.keyspace, operation.table]
                                                    .filter(Boolean)
                                                    .join('.')}
                                            </strong>
                                            {operation.canDropData && (
                                                <span className="ps-badge is-error">
                                                    {t('deployRequests.dropsData')}
                                                </span>
                                            )}
                                            {operation.state && (
                                                <span className="ps-badge">
                                                    {stateLabel(operation.state)}
                                                    {operation.progress !== null
                                                        ? ` · ${Math.round(operation.progress)}%`
                                                        : ''}
                                                </span>
                                            )}
                                        </div>
                                        {operation.ddl && (
                                            <pre className="ps-code">{operation.ddl}</pre>
                                        )}
                                    </article>
                                ))
                            ) : (
                                <p className="ps-hint">{t('deployRequests.noOperations')}</p>
                            )
                        ) : (
                            <Unavailable reason={data.operations.reason} />
                        )}
                    </PanelSection>
                </>
            )}
        </>
    );
}
