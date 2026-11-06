import { useCallback, useEffect, useRef, useState } from 'react';
import { amountOf, type Balances } from '../balances/useBalances';
import type { BuiltSwap, SubmitResult, SwapProgress } from '../sodax/swap';
import type { DemoToken } from '../tokens';

// After the source transaction is sent: hand it to Sodax, then poll Sodax's status and the destination balance until
// the output arrives. Cross-chain swaps go source chain → Sodax's hub (Sonic) → solver → destination chain, which
// usually takes a minute or two and can take longer; past SETTLING_MS the page says "still settling", and at
// TIMEOUT_MS it stops polling and offers to keep watching.

export const POLL_MS = 6_000;
export const SETTLING_MS = 3 * 60_000;
export const TIMEOUT_MS = 15 * 60_000;

export interface Tracking {
  srcTxHash: string;
  startedAt: number;
  submit: { status: 'running' } | { status: 'done'; result: SubmitResult } | { status: 'error'; message: string };
  progress: SwapProgress | null;
  deliveryTxHash: string | null;
  /** The destination balance when the swap was sent, and how much arrived since. */
  baseline: bigint | undefined;
  received: bigint | null;
  phase: 'watching' | 'settling' | 'delivered' | 'failed' | 'timed_out';
}

interface StartArgs {
  built: BuiltSwap;
  srcTxHash: string;
  srcAddress: string;
  output: DemoToken;
  /** The destination amount before the swap (read when it was sent). */
  baseline: bigint | undefined;
}

type Sodax = typeof import('../sodax/swap');

export function useSwapTracker(balances: Balances) {
  const [tracking, setTracking] = useState<Tracking | null>(null);
  const args = useRef<StartArgs | null>(null);
  const run = useRef(0);
  const balancesRef = useRef(balances);
  balancesRef.current = balances;

  const loop = useCallback(async (a: StartArgs, startedAt: number, id: number) => {
    const sodax: Sodax = await import('../sodax/swap');
    const live = () => id === run.current;
    const update = (f: (t: Tracking) => Tracking) => live() && setTracking((t) => (t ? f(t) : t));
    let deliveryAsked = false;
    while (live()) {
      const elapsed = Date.now() - startedAt;
      // Sodax's view of the swap.
      try {
        const progress = await sodax.swapStatus(a.built.chain, a.srcTxHash);
        update((t) => ({ ...t, progress, phase: progress.stage === 'failed' && t.phase !== 'delivered' ? 'failed' : t.phase }));
        if (progress.fillTxHash && !deliveryAsked) {
          deliveryAsked = true;
          void sodax.deliveryTx(a.output.chain, progress.fillTxHash).then((h) => h && update((t) => ({ ...t, deliveryTxHash: h })));
        }
      } catch {
        // A status read failing is not the swap failing: try again next round.
      }
      // The user's view: did the destination balance go up?
      try {
        const snap = await balancesRef.current.refresh();
        const now = amountOf(snap, a.output.id);
        if (a.baseline !== undefined && now !== undefined && now > a.baseline) {
          update((t) => ({ ...t, received: now - (a.baseline ?? 0n), phase: 'delivered' }));
          return;
        }
      } catch {
        // Same: next round.
      }
      if (!live()) return;
      if (elapsed > TIMEOUT_MS) {
        update((t) => ({ ...t, phase: t.phase === 'failed' ? 'failed' : 'timed_out' }));
        return;
      }
      if (elapsed > SETTLING_MS) update((t) => (t.phase === 'watching' ? { ...t, phase: 'settling' } : t));
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }, []);

  const start = useCallback(
    (a: StartArgs) => {
      const id = ++run.current;
      args.current = a;
      const startedAt = Date.now();
      setTracking({
        srcTxHash: a.srcTxHash,
        startedAt,
        submit: { status: 'running' },
        progress: null,
        deliveryTxHash: null,
        baseline: a.baseline,
        received: null,
        phase: 'watching',
      });
      void import('../sodax/swap')
        .then((m) => m.submitToSodax(a.built, a.srcTxHash, a.srcAddress))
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
