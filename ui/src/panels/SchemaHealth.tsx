import {openUrl, usePluginTranslation} from '@tabularis/plugin-api';
import {Feedback} from '../components/Feedback';
import {PanelSection} from '../components/PanelSection';
import {docsUrl} from '../utils/links';
import {stateLabel} from '../utils/status';
import {RefreshButton} from './RefreshButton';
import type {Bound, Optional} from './types';
import {Unavailable} from './Unavailable';
import {useServiceData} from './useServiceData';

interface SchemaHealthData {
    recommendations: Optional<{
        items: {
            number: number;
            title: string;
            type: string | null;
            keyspace: string | null;
            table: string | null;
            ddl: string;
        }[];
    }>;
    lint: Optional<{
        items: {
            code: string | null;
            subject: string | null;
            keyspace: string | null;
            table: string | null;
            column: string | null;
            description: string;
            docsUrl: string | null;
        }[];
    }>;
}

const qualified = (...parts: (string | null)[]) => parts.filter(Boolean).join('.');

export function SchemaHealth({bound}: {bound: Bound}) {
    const t = usePluginTranslation('planetscale');
    const result = useServiceData<SchemaHealthData>(bound, 'account_schema_health');
    const data = result.data;
    return (
        <>
            <Feedback pending={result.pending} error={result.error} />
            <PanelSection
                title={t('schema.recommendations')}
                hint={t('schema.recommendationsHint')}
                actions={
                    <RefreshButton pending={result.pending} onClick={() => void result.load()} />
                }
            >
                {data && !data.recommendations.available && (
                    <Unavailable reason={data.recommendations.reason} />
                )}
                {data?.recommendations.available &&
                    (data.recommendations.items.length ? (
                        data.recommendations.items.map((item) => (
                            <article key={item.number} className="ps-lint">
                                <div className="ps-lint-title">
                                    {item.type && (
                                        <span className="ps-badge is-warning">
                                            {stateLabel(item.type)}
                                        </span>
                                    )}
                                    <strong>
                                        {item.title || qualified(item.keyspace, item.table)}
                                    </strong>
                                </div>
                                {item.title && (item.keyspace || item.table) && (
                                    <p>
                                        <code>{qualified(item.keyspace, item.table)}</code>
                                    </p>
                                )}
                                {item.ddl && <pre className="ps-code">{item.ddl}</pre>}
                            </article>
                        ))
                    ) : (
                        <p className="ps-hint">{t('schema.noRecommendations')}</p>
                    ))}
            </PanelSection>
            <PanelSection title={t('schema.lint')} hint={t('schema.lintHint')}>
                {data && !data.lint.available && <Unavailable reason={data.lint.reason} />}
                {data?.lint.available &&
                    (data.lint.items.length ? (
                        data.lint.items.map((item, index) => {
                            const url = docsUrl(item.docsUrl);
                            const target = qualified(item.keyspace, item.table, item.column);
                            return (
                                <article key={index} className="ps-lint">
                                    <div className="ps-lint-title">
                                        {item.code && (
                                            <span className="ps-badge is-error">{item.code}</span>
                                        )}
                                        {target && <code>{target}</code>}
                                    </div>
                                    <p>{item.description}</p>
                                    {url && (
                                        <button
                                            type="button"
                                            className="ps-link"
                                            onClick={() => void openUrl(url)}
                                        >
                                            {t('schema.docs')}
                                        </button>
                                    )}
                                </article>
                            );
                        })
                    ) : (
                        <p className="ps-hint">{t('schema.noLint')}</p>
                    ))}
            </PanelSection>
        </>
    );
}
