import {usePluginTranslation} from '@tabularis/plugin-api';

export function Feedback({pending, error}: {pending?: boolean; error?: string}) {
    const t = usePluginTranslation('planetscale');
    return (
        <>
            {pending && (
                <p role="status" className="ps-feedback ps-pending">
                    {t('loading')}
                </p>
            )}
            {error && (
                <p role="alert" className="ps-feedback is-error">
                    {error}
                </p>
            )}
        </>
    );
}
