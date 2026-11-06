import { useCallback, useRef, useState } from 'react';

export type ActionState<T> =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; value: T }
  | { status: 'error'; error: unknown };

/**
 * Tracks one async action for the UI. `run` takes the PROMISE, not a function to call later: the SDK call itself
 * happens in your click handler, synchronously, so Hana's popup can open in that click.
 */
export function useAction<T>() {
  const [state, setState] = useState<ActionState<T>>({ status: 'idle' });
  const seq = useRef(0);
  const run = useCallback((promise: Promise<T>) => {
    const id = ++seq.current;
    setState({ status: 'running' });
    promise.then(
      (value) => id === seq.current && setState({ status: 'done', value }),
      (error: unknown) => id === seq.current && setState({ status: 'error', error }),
    );
    return promise;
  }, []);
  const reset = useCallback(() => {
    seq.current++;
    setState({ status: 'idle' });
  }, []);
  return { state, run, reset, running: state.status === 'running' };
}
