import {usePluginTranslation} from '@tabularis/plugin-api';

export function Unavailable({reason}: {reason: string}) {
    const t = usePluginTranslation('planetscale');
    return (
        <p role="status" className="ps-feedback">
            {t('unavailable')} {reason}
        </p>
    );
}
