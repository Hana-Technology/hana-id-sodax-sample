// What happens after the source transaction is sent, without React: hand it to Sodax, then poll Sodax's status and the
// destination balance until the output arrives. A swap goes source chain → Sodax's hub (Sonic) → solver → destination
// chain; a bridge goes source chain → hub → destination chain, and Sodax's own status stops at the hub. For both, the
// destination balance going up is what ends it. That usually takes a minute or two and can take longer: past SETTLING_MS
// the page says "still settling", and at TIMEOUT_MS it stops polling and offers to keep watching.
import type { BridgeProgress, BuiltBridge } from '../sodax/bridge';
import type { BuiltSwap, SubmitResult, SwapProgress } from '../sodax/swap';
import type { DemoChain, DemoToken } from '../sodax/tokens';
import type { FlowMode } from './flow';

export const POLL_MS = 6_000;
export const SETTLING_MS = 3 * 60_000;
export const TIMEOUT_MS = 15 * 60_000;

export type TrackProgress = SwapProgress | BridgeProgress;

export interface Tracking {
  flow: FlowMode;
  srcTxHash: string;
  startedAt: number;
  submit: { status: 'running' } | { status: 'done'; result: SubmitResult } | { status: 'error'; message: string };
  progress: TrackProgress | null;
  deliveryTxHash: string | null;
  /** The destination balance when the transaction was sent, and how much arrived since. */
  baseline: bigint | undefined;
  received: bigint | null;
  phase: 'watching' | 'settling' | 'delivered' | 'failed' | 'timed_out';
}

interface StartCommon {
  srcTxHash: string;
  srcAddress: string;
  output: DemoToken;
  /** The destination amount before the send (read when it was sent). */
  baseline: bigint | undefined;
}

export type StartArgs = (
  | { flow: 'swap'; built: Pick<BuiltSwap, 'chain' | 'intent' | 'relayData'> }
  | { flow: 'bridge'; built: Pick<BuiltBridge, 'chain' | 'relayData'> }
  /** Found again after a reload, and Sodax had already taken it: there is only its status to follow. */
  | { flow: FlowMode; built: { chain: DemoChain }; handedOver: true }
) &
  StartCommon;

const TAKEN: SubmitResult = { ok: true, via: 'backend' };

export interface TrackOps {
  submit(): Promise<SubmitResult>;
  status(): Promise<TrackProgress>;
  /** The delivery transaction once a solver has filled a swap; bridges have no fill to look up. */
  delivery?(fillTxHash: string): Promise<string | null>;
}

const loaded = new WeakMap<StartArgs, Promise<TrackOps>>();

/** Sodax's submit and status calls for this flow, loaded on first use so pages without a swap stay light. */
export function opsFor(a: StartArgs): Promise<TrackOps> {
  const known = loaded.get(a);
  if (known) return known;
  const p = loadOps(a);
  loaded.set(a, p);
  p.catch(() => loaded.delete(a));
  return p;
}

async function loadOps(a: StartArgs): Promise<TrackOps> {
  if (a.flow === 'bridge') {
    const m = await import('../sodax/bridge');
    return { submit: async () => ('handedOver' in a ? TAKEN : m.submitBridge(a.built, a.srcTxHash, a.srcAddress)), status: () => m.bridgeStatus(a.built.chain, a.srcTxHash) };
  }
  const m = await import('../sodax/swap');
  return {
    submit: async () => ('handedOver' in a ? TAKEN : m.submitToSodax(a.built, a.srcTxHash, a.srcAddress)),
    status: () => m.swapStatus(a.built.chain, a.srcTxHash),
    delivery: (h) => m.deliveryTx(a.output.chain, h),
  };
}

const submits = new WeakMap<StartArgs, Promise<SubmitResult>>();

/** Hands a sent transaction to Sodax once, whoever asks; one that failed is handed over again when asked again. */
export function submitOnce(a: StartArgs): Promise<SubmitResult> {
  const known = submits.get(a);
  if (known) return known;
  const p = opsFor(a).then((ops) => ops.submit());
  submits.set(a, p);
  p.then(
    (r) => r.ok || submits.delete(a),
    () => submits.delete(a),
  );
  return p;
}

export function initialTracking(a: StartArgs, startedAt: number): Tracking {
  return { flow: a.flow, srcTxHash: a.srcTxHash, startedAt, submit: { status: 'running' }, progress: null, deliveryTxHash: null, baseline: a.baseline, received: null, phase: 'watching' };
}

/**
 * A status read applied to the tracking state. For a bridge, a round without an answer (the Sodax cooldown, or nothing
 * delivered yet) keeps the last known stage, so a bridge already settled on the hub doesn't read as relaying again.
 */
export function applyProgress(t: Tracking, next: TrackProgress): Tracking {
  const progress = t.flow === 'bridge' && next.source === 'none' && t.progress ? { ...t.progress, detail: next.detail ?? t.progress.detail } : next;
  return { ...t, progress, phase: progress.stage === 'failed' && t.phase !== 'delivered' ? 'failed' : t.phase };
}

/** Where a bridge stands: `settled` is on Sodax's hub, `arrived` is the destination balance going up. */
export function bridgeStage(t: Pick<Tracking, 'phase' | 'progress'>): 'relaying' | 'settled' | 'arrived' | 'failed' {
  if (t.phase === 'delivered') return 'arrived';
  if (t.phase === 'failed') return 'failed';
  return t.progress?.stage === 'settled' ? 'settled' : 'relaying';
}

export interface TrackContext {
  ops: TrackOps;
  /** The destination balance now, or undefined when it can't be read. */
  readBalance(): Promise<bigint | undefined>;
  startedAt: number;
  baseline: bigint | undefined;
  /** False once this run is superseded: stop without touching state. */
  live(): boolean;
  update(f: (t: Tracking) => Tracking): void;
  now?(): number;
  sleep?(ms: number): Promise<void>;
}

/** Polls until the output arrives, the run is superseded, or TIMEOUT_MS passes. */
export async function runTracking({ ops, readBalance, startedAt, baseline, live, update, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: TrackContext): Promise<void> {
  let deliveryAsked = false;
  while (live()) {
    const elapsed = now() - startedAt;
    // Sodax's view of it.
    try {
      const progress = await ops.status();
      update((t) => applyProgress(t, progress));
      if (ops.delivery && progress.fillTxHash && !deliveryAsked) {
        deliveryAsked = true;
        void ops.delivery(progress.fillTxHash).then((h) => h && update((t) => ({ ...t, deliveryTxHash: h })));
      }
    } catch {
      // A status read failing is not the transfer failing: try again next round.
    }
    // The user's view: did the destination balance go up?
    try {
      const balance = await readBalance();
      if (baseline !== undefined && balance !== undefined && balance > baseline) {
        update((t) => ({ ...t, received: balance - baseline, phase: 'delivered' }));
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
    await sleep(POLL_MS);
  }
}
