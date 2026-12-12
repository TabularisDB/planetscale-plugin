import {useCallback, useEffect} from 'react';
import {useTask} from '../hooks/useTask';
import type {Bound} from './types';

/** Load one account-scoped resource for the bound branch, and reload it on demand. */
export function useServiceData<T>(
    bound: Bound,
    method: string,
    args: Record<string, unknown> = {},
) {
    const task = useTask<T>();
    const {run} = task;
    const {call} = bound;
    const key = JSON.stringify(args);
    const load = useCallback(
        () => run(() => call<T>(method, JSON.parse(key) as Record<string, unknown>)),
        [call, key, method, run],
    );
    useEffect(() => {
        void Promise.resolve().then(load);
    }, [load]);
    return {...task, load};
}
