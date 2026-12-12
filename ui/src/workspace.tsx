import {
    PluginWorkspaceShell,
    openUrl,
    usePluginTranslation,
    type SlotComponentProps,
} from '@tabularis/plugin-api';
import type {ReactNode} from 'react';
import {Feedback} from './components/Feedback';
import {useBinding} from './hooks/useBinding';
import {Backups} from './panels/Backups';
import {Branches} from './panels/Branches';
import {DeployRequests} from './panels/DeployRequests';
import {Insights} from './panels/Insights';
import {Overview} from './panels/Overview';
import {SchemaHealth} from './panels/SchemaHealth';
import {isServiceId, type ServiceId} from './services';
import {dashboardUrl, type DashboardSection} from './utils/dashboard';
import {styles} from './styles';

const sections: Record<ServiceId, DashboardSection> = {
    overview: 'overview',
    branches: 'branches',
    deployRequests: 'deploy-requests',
    insights: 'insights',
    schema: 'branch',
    backups: 'backups',
};

export default function PlanetScaleWorkspace({context}: SlotComponentProps) {
    const t = usePluginTranslation('planetscale');
    if (context.driver !== 'planetscale') return null;
    const service = context.workspaceId;
    const connectionId = typeof context.connectionId === 'string' ? context.connectionId : null;
    if (!isServiceId(service)) return <p role="status">{t('unknownService')}</p>;
    if (!connectionId) return <p role="status">{t('noConnection')}</p>;
    return (
        <Workspace
            key={`${connectionId}:${service}`}
            connectionId={connectionId}
            connectionName={
                typeof context.connectionName === 'string' ? context.connectionName : undefined
            }
            service={service}
        />
    );
}

function Workspace({
    connectionId,
    connectionName,
    service,
}: {
    connectionId: string;
    connectionName?: string;
    service: ServiceId;
}) {
    const t = usePluginTranslation('planetscale');
    const bound = useBinding(connectionId);
    const binding = bound.binding;
    const url = dashboardUrl(
        binding?.organization,
        binding?.database,
        binding?.branch,
        sections[service],
    );
    let content: ReactNode;
    if (!bound.ready)
        content = (
            <>
                <Feedback pending={bound.pending} error={bound.error} />
                {bound.needsAccount && (
                    <button type="button" className="ps-button" onClick={bound.connectAccount}>
                        {t('binding.connectAccountAction')}
                    </button>
                )}
            </>
        );
    else if (service === 'overview')
        content = <Overview connectionId={connectionId} bound={bound} />;
    else if (service === 'branches') content = <Branches bound={bound} />;
    else if (service === 'deployRequests') content = <DeployRequests bound={bound} />;
    else if (service === 'insights') content = <Insights bound={bound} />;
    else if (service === 'schema') content = <SchemaHealth bound={bound} />;
    else content = <Backups bound={bound} />;
    return (
        <div className="ps-panel">
            <style>{styles}</style>
            <PluginWorkspaceShell
                title={t(`services.${service}`)}
                subtitle={
                    binding?.database && binding.branch
                        ? `${binding.database} · ${binding.branch}`
                        : (connectionName ?? t('selectedConnection'))
                }
                actions={
                    url ? (
                        <button type="button" className="ps-link" onClick={() => void openUrl(url)}>
                            {t('openDashboard')}
                        </button>
                    ) : undefined
                }
            >
                {content}
            </PluginWorkspaceShell>
        </div>
    );
}
