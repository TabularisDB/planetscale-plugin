import {usePluginTranslation} from '@tabularis/plugin-api';

export function RefreshButton({pending, onClick}: {pending: boolean; onClick: () => void}) {
    const t = usePluginTranslation('planetscale');
    return (
        <button type="button" className="ps-button" disabled={pending} onClick={onClick}>
            {t('refresh')}
        </button>
    );
}
