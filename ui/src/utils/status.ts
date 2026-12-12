export type Tone = 'ok' | 'warning' | 'error' | 'neutral';

/** Deployment states of a deploy request, grouped by what they mean for the reader. */
export function deploymentTone(state: string | null): Tone {
    if (!state) return 'neutral';
    if (state === 'complete' || state === 'complete_revert') return 'ok';
    if (state === 'ready' || state === 'no_changes' || state === 'pending') return 'neutral';
    if (/error|cancel/.test(state)) return 'error';
    return 'warning';
}

/** API states are snake_case words; show them as plain text. */
export function stateLabel(state: string | null): string {
    return state ? state.replaceAll('_', ' ') : '—';
}
