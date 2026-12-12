import {usePluginTranslation} from '@tabularis/plugin-api';
import {DataTable} from '../components/DataTable';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {formatDate} from '../utils/format';
import {stateLabel} from '../utils/status';
import {RefreshButton} from './RefreshButton';
import type {Bound} from './types';
import {useServiceData} from './useServiceData';

export const branchColumns = [
    'name',
    'kind',
    'state',
    'parent',
    'safeMigrations',
    'region',
    'clusterSize',
    'updatedAt',
] as const;

interface Branch {
    name: string;
    production: boolean;
    state: string | null;
    safeMigrations: boolean;
    parent: string | null;
    region: string | null;
    clusterSize: string | null;
    updatedAt: string | null;
}

export function Branches({bound}: {bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<{branches: Branch[]}>(bound, 'account_branches');
    const branches = result.data?.branches;
    return (
        <PanelSection
            title={t('branches.title')}
            hint={t('branches.hint')}
            actions={<RefreshButton pending={result.pending} onClick={() => void result.load()} />}
        >
            <Feedback pending={result.pending} error={result.error} />
            {branches &&
                (branches.length ? (
                    <DataTable
                        data={{
                            columns: branchColumns.map((column) => t(`branches.columns.${column}`)),
                            rows: branches.map((branch) => [
                                branch.name === bound.binding?.branch
                                    ? `${branch.name} · ${t('branches.current')}`
                                    : branch.name,
                                branch.production
                                    ? t('branch.production')
                                    : t('branch.development'),
                                stateLabel(branch.state),
                                branch.parent,
                                branch.safeMigrations ? t('yes') : t('no'),
                                branch.region,
                                branch.clusterSize,
                                formatDate(branch.updatedAt),
                            ]),
                        }}
                    />
                ) : (
                    <p className="ps-hint">{t('branches.empty')}</p>
                ))}
        </PanelSection>
    );
}
