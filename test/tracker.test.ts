import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BridgeProgress, BuiltBridge } from '../src/sodax/bridge';
import type { BuiltSwap, SwapProgress } from '../src/sodax/swap';
import { applyProgress, bridgeStage, initialTracking, opsFor, POLL_MS, runTracking, TIMEOUT_MS, type StartArgs, type TrackOps, type Tracking } from '../src/swap/tracker';
import { tokenById } from '../src/sodax/tokens';

const h = vi.hoisted(() => ({
  submitBridge: vi.fn(async () => ({ ok: true as const, via: 'backend' as const })),
  bridgeStatus: vi.fn(async () => ({ stage: 'relaying' as const, source: 'none' as const, raw: 'x' })),
  submitToSodax: vi.fn(async () => ({ ok: true as const, via: 'relay' as const })),
  swapStatus: vi.fn(async () => ({ stage: 'on_hub' as const, source: 'solver' as const, raw: 'y' })),
  deliveryTx: vi.fn(async () => null),
}));

vi.mock('../src/sodax/bridge', () => ({ submitBridge: h.submitBridge, bridgeStatus: h.bridgeStatus }));
vi.mock('../src/sodax/swap', () => ({ submitToSodax: h.submitToSodax, swapStatus: h.swapStatus, deliveryTx: h.deliveryTx }));

const usdc = tokenById('stellar:USDC');
const common = { srcTxHash: '0xsrc', srcAddress: '0xme', output: usdc, baseline: 100n };
const bridge: StartArgs = { flow: 'bridge', built: { chain: 'base' } as BuiltBridge, ...common };
const swap: StartArgs = { flow: 'swap', built: { chain: 'base' } as BuiltSwap, ...common };
const fresh = (a: StartArgs = bridge): Tracking => initialTracking(a, 1_000);

const relaying: BridgeProgress = { stage: 'relaying', source: 'backend', raw: 'relaying' };
const settled: BridgeProgress = { stage: 'settled', source: 'backend', raw: 'executed', hubTxHash: '0xhub' };
const failedStatus: BridgeProgress = { stage: 'failed', source: 'backend', raw: 'failed', detail: 'no liquidity' };
const noAnswer: BridgeProgress = { stage: 'relaying', source: 'none', raw: 'paused', detail: 'Paused until later' };

describe('opsFor: submit and status by mode', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a bridge uses the bridge calls and has no solver delivery', async () => {
    const ops = await opsFor(bridge);
    await ops.submit();
    await ops.status();
    expect(h.submitBridge).toHaveBeenCalledWith(bridge.built, '0xsrc', '0xme');
    expect(h.bridgeStatus).toHaveBeenCalledWith('base', '0xsrc');
    expect(h.submitToSodax).not.toHaveBeenCalled();
    expect(ops.delivery).toBeUndefined();
  });

  it('a swap uses the swap calls', async () => {
    const ops = await opsFor(swap);
    await ops.submit();
    await ops.status();
    expect(h.submitToSodax).toHaveBeenCalled();
    expect(h.swapStatus).toHaveBeenCalled();
    expect(h.submitBridge).not.toHaveBeenCalled();
    expect(ops.delivery).toBeDefined();
  });
});

describe('bridgeStage: relaying → settled on hub → arrived', () => {
  it('starts relaying', () => {
    expect(bridgeStage(fresh())).toBe('relaying');
    expect(bridgeStage(applyProgress(fresh(), relaying))).toBe('relaying');
  });

  it('settled on the hub is not arrived', () => {
    const t = applyProgress(fresh(), settled);
    expect(bridgeStage(t)).toBe('settled');
    expect(t.phase).toBe('watching');
  });

  it('arrives only when the balance watcher says delivered', () => {
    expect(bridgeStage({ ...applyProgress(fresh(), settled), phase: 'delivered' })).toBe('arrived');
  });

  it('reports a failure', () => {
    const t = applyProgress(fresh(), failedStatus);
    expect(t.phase).toBe('failed');
    expect(bridgeStage(t)).toBe('failed');
  });
});

describe('applyProgress', () => {
  it('keeps "settled" through a round without an answer, and shows why', () => {
    const t = applyProgress(applyProgress(fresh(), settled), noAnswer);
    expect(t.progress?.stage).toBe('settled');
    expect(t.progress?.raw).toBe('executed');
    expect(t.progress?.detail).toBe('Paused until later');
  });

  it('uses a round without an answer when there is nothing yet', () => {
    expect(applyProgress(fresh(), noAnswer).progress).toEqual(noAnswer);
  });

  it('leaves a swap’s status as it was', () => {
    const on: SwapProgress = { stage: 'on_hub', source: 'solver', raw: 'y' };
    const none: SwapProgress = { stage: 'relaying', source: 'none', raw: 'LOOKUP_FAILED' };
    expect(applyProgress(applyProgress(fresh(swap), on), none).progress).toEqual(none);
  });
});

/** Runs the loop with a scripted status and balance, a fake clock, and no real waiting. */
async function drive(opts: { statuses: BridgeProgress[]; balances: (bigint | undefined)[]; baseline?: bigint | undefined }) {
  const baseline = 'baseline' in opts ? opts.baseline : 100n;
  let t = fresh({ ...bridge, baseline });
  let clock = 1_000;
  let round = 0;
  const seen: string[] = [];
  const phases: string[] = [];
  const ops: TrackOps = {
    submit: async () => ({ ok: true, via: 'backend' }),
    status: async () => opts.statuses[Math.min(round, opts.statuses.length - 1)]!,
  };
  await runTracking({
    ops,
    baseline,
    startedAt: 1_000,
    live: () => round < 500,
    update: (f) => {
      t = f(t);
      seen.push(bridgeStage(t));
      phases.push(t.phase);
    },
    readBalance: async () => opts.balances[Math.min(round, opts.balances.length - 1)],
    now: () => clock,
    sleep: async (ms) => {
      expect(ms).toBe(POLL_MS);
      clock += ms;
      round++;
    },
  });
  return { t, seen, phases, rounds: round };
}

describe('runTracking: the balance is what ends a bridge', () => {
  it('goes relaying → settled → arrived, and only the balance going up finishes it', async () => {
    const { t, seen } = await drive({ statuses: [relaying, settled, settled], balances: [100n, 100n, 150n] });
    expect(seen).toEqual(['relaying', 'settled', 'settled', 'arrived']);
    expect(t.phase).toBe('delivered');
    expect(t.received).toBe(50n);
  });

  it('keeps watching after Sodax says executed', async () => {
    const { t, rounds } = await drive({ statuses: [settled], balances: [100n, 100n, 100n, 100n, 101n] });
    expect(rounds).toBe(4);
    expect(t.phase).toBe('delivered');
  });

  it('says "settling" after SETTLING_MS, on the way to the timeout', async () => {
    const { t, phases } = await drive({ statuses: [settled], balances: [100n] });
    expect(phases[0]).toBe('watching');
    expect(phases).toContain('settling');
    expect(t.phase).toBe('timed_out');
  });

  it('stops at TIMEOUT_MS when nothing arrives', async () => {
    const { t, rounds } = await drive({ statuses: [relaying], balances: [100n] });
    expect(t.phase).toBe('timed_out');
    expect(rounds * POLL_MS).toBeGreaterThan(TIMEOUT_MS);
  });

  it('a failure stays a failure at the timeout, unless the funds still arrive', async () => {
    expect((await drive({ statuses: [failedStatus], balances: [100n] })).t.phase).toBe('failed');
    expect((await drive({ statuses: [failedStatus], balances: [100n, 101n] })).t.phase).toBe('delivered');
  });

  it('does not claim arrival without a baseline', async () => {
    const { t } = await drive({ statuses: [settled], balances: [999n], baseline: undefined });
    expect(t.phase).toBe('timed_out');
    expect(t.received).toBeNull();
  });

  it('a status read that throws is not a failure', async () => {
    const baseline = 100n;
    let t = fresh();
    let n = 0;
    await runTracking({
      ops: { submit: async () => ({ ok: true, via: 'relay' }), status: async () => { throw new Error('boom'); } },
      baseline,
      startedAt: 1_000,
      live: () => true,
      update: (f) => (t = f(t)),
      readBalance: async () => (++n > 1 ? 101n : 100n),
      now: () => 1_000,
      sleep: async () => {},
    });
    expect(t.phase).toBe('delivered');
    expect(t.progress).toBeNull();
  });

  it('a superseded run stops without touching state', async () => {
    let updates = 0;
    await runTracking({
      ops: { submit: async () => ({ ok: true, via: 'relay' }), status: async () => relaying },
      baseline: 100n,
      startedAt: 1_000,
      live: () => false,
      update: () => updates++,
      readBalance: async () => 200n,
      now: () => 1_000,
      sleep: async () => {},
    });
    expect(updates).toBe(0);
  });
});
