import {usePluginTranslation} from '@tabularis/plugin-api';
import {DataTable} from '../components/DataTable';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {formatBytes, formatDate} from '../utils/format';
import {stateLabel} from '../utils/status';
import {RefreshButton} from './RefreshButton';
import type {Bound, Optional} from './types';
import {Unavailable} from './Unavailable';
import {useServiceData} from './useServiceData';

export const backupColumns = [
    'name',
    'state',
    'size',
    'policy',
    'protected',
    'createdAt',
    'expiresAt',
] as const;

interface Backup {
    name: string;
    state: string | null;
    size: number | null;
    policy: string | null;
    protected: boolean;
    createdAt: string | null;
    expiresAt: string | null;
}

export function Backups({bound}: {bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<Optional<{backups: Backup[]}>>(bound, 'account_backups');
    const data = result.data;
    return (
        <PanelSection
            title={t('backups.title')}
            hint={t('backups.hint')}
            actions={<RefreshButton pending={result.pending} onClick={() => void result.load()} />}
        >
            <Feedback pending={result.pending} error={result.error} />
            {data && !data.available && <Unavailable reason={data.reason} />}
            {data?.available &&
                (data.backups.length ? (
                    <DataTable
                        data={{
                            columns: backupColumns.map((column) => t(`backups.columns.${column}`)),
                            rows: data.backups.map((backup) => [
                                backup.name,
                                stateLabel(backup.state),
                                formatBytes(backup.size),
                                backup.policy,
                                backup.protected ? t('yes') : t('no'),
                                formatDate(backup.createdAt),
                                formatDate(backup.expiresAt),
                            ]),
                        }}
                    />
                ) : (
                    <p className="ps-hint">{t('backups.empty')}</p>
                ))}
        </PanelSection>
    );
}
