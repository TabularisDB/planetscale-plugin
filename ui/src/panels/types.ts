import type {useBinding} from '../hooks/useBinding';

export type Bound = ReturnType<typeof useBinding>;
export type Optional<T> = ({available: true} & T) | {available: false; reason: string};
