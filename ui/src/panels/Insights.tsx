import {useState} from 'react';
import {usePluginTranslation} from '@tabularis/plugin-api';
import {DataTable} from '../components/DataTable';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {formatDate, formatMs} from '../utils/format';
import {RefreshButton} from './RefreshButton';
import type {Bound, Optional} from './types';
import {Unavailable} from './Unavailable';
import {useServiceData} from './useServiceData';

export const periods = ['1h', '6h', '1d', '7d'] as const;
type Period = (typeof periods)[number];
export const insightColumns = [
    'sql',
    'type',
    'tables',
    'count',
    'totalTime',
    'share',
    'p50',
    'p99',
    'rowsRead',
    'errors',
    'lastRun',
] as const;

interface Query {
    fingerprint: string;
    type: string | null;
    sql: string;
    tables: string[];
    count: number;
    errors: number;
    totalMs: number | null;
    totalPercent: number | null;
    p50Ms: number | null;
    p99Ms: number | null;
    rowsReadPerReturned: number | null;
    lastRunAt: string | null;
}

export function Insights({bound}: {bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const [period, setPeriod] = useState<Period>('1d');
    return (
        <>
            <div className="ps-row" role="group" aria-label={t('insights.period')}>
                {periods.map((value) => (
                    <button
                        key={value}
                        type="button"
                        className={`ps-button${period === value ? ' ps-button-primary' : ''}`}
                        aria-pressed={period === value}
                        onClick={() => setPeriod(value)}
                    >
                        {t(`insights.periods.${value}`)}
                    </button>
                ))}
            </div>
            <QueryTable key={period} bound={bound} period={period} />
        </>
    );
}

function QueryTable({bound, period}: {bound: Bound; period: Period}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<Optional<{queries: Query[]}>>(bound, 'account_insights', {
        period,
    });
    const data = result.data;
    return (
        <PanelSection
            title={t('insights.title')}
            hint={t('insights.hint')}
            actions={<RefreshButton pending={result.pending} onClick={() => void result.load()} />}
        >
            <Feedback pending={result.pending} error={result.error} />
            {data && !data.available && <Unavailable reason={data.reason} />}
            {data?.available &&
                (data.queries.length ? (
                    <DataTable
                        data={{
                            columns: insightColumns.map((column) =>
                                t(`insights.columns.${column}`),
                            ),
                            rows: data.queries.map((query) => [
                                query.sql,
                                query.type,
                                query.tables.join(', '),
                                query.count,
                                formatMs(query.totalMs),
                                query.totalPercent === null
                                    ? null
                                    : `${query.totalPercent.toFixed(1)}%`,
                                formatMs(query.p50Ms),
                                formatMs(query.p99Ms),
                                query.rowsReadPerReturned === null
                                    ? null
                                    : Number(query.rowsReadPerReturned.toFixed(2)),
                                query.errors,
                                formatDate(query.lastRunAt),
                            ]),
                        }}
                    />
                ) : (
                    <p className="ps-hint">{t('insights.empty')}</p>
                ))}
        </PanelSection>
    );
}
