import { useCallback, useEffect, useRef, useState } from 'react';
import { amountOf, type Balances } from '../balances/useBalances';
import type { DemoToken } from '../tokens';
import { initialTracking, opsFor, runTracking, type StartArgs, type Tracking } from './tracker';

// After the source transaction is sent: the polling itself lives in tracker.ts; this hook holds its state for the page.

export type { Tracking } from './tracker';

export function useSwapTracker(balances: Balances) {
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const args = useRef<StartArgs | null>(null);
  const run = useRef(0);
  const balancesRef = useRef(balances);
  balancesRef.current = balances;

  const loop = useCallback(async (a: StartArgs, startedAt: number, id: number) => {
    const ops = await opsFor(a);
    const live = () => id === run.current;
    await runTracking({
      ops,
      startedAt,
      baseline: a.baseline,
      live,
      update: (f) => live() && setTracking((t) => (t ? f(t) : t)),
      readBalance: async () => amountOf(await balancesRef.current.refresh(), a.output.id),
    });
  }, []);

  const start = useCallback(
    (a: StartArgs) => {
      const id = ++run.current;
      args.current = a;
      const startedAt = Date.now();
      setTracking(initialTracking(a, startedAt));
      void opsFor(a)
        .then((ops) => ops.submit())
        .then(
          (result) => id === run.current && setTracking((t) => (t ? { ...t, submit: { status: 'done', result } } : t)),
          (e: unknown) => id === run.current && setTracking((t) => (t ? { ...t, submit: { status: 'error', message: e instanceof Error ? e.message : String(e) } } : t)),
        );
      void loop(a, startedAt, id);
    },
    [loop],
  );

  /** After a timeout: poll again for another TIMEOUT_MS. */
  const keepWatching = useCallback(() => {
    const a = args.current;
    if (!a) return;
    const id = ++run.current;
    const startedAt = Date.now();
    setTracking((t) => (t ? { ...t, phase: 'watching', startedAt } : t));
    void loop(a, startedAt, id);
  }, [loop]);

  const reset = useCallback(() => {
    run.current++;
    args.current = null;
    setTracking(null);
  }, []);

  useEffect(
    () => () => {
      run.current++;
    },
    [],
  );

  return { tracking, start, keepWatching, reset, baselineOf: (token: DemoToken) => amountOf(balances.latest(), token.id) };
}
