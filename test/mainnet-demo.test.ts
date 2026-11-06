import { HanaError, ProviderRpcError, type MainnetDemo } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { demoAllows, demoRules, refusalText, watchMainnetDemo, type DemoSource, type DemoState } from '../src/hana/mainnetDemo';

const DEMO: MainnetDemo = {
  evmChains: [8453],
  stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015',
  txCapUsdMicros: '9990000',
  txCapUsd: '9.99',
  pricesReviewedAt: '2026-11-06',
  pricesValidUntilMs: Date.UTC(2026, 11, 21),
};

/** A HanaClient stand-in: `mainnetDemo`, `ready` and the `mainnetDemoChanged` event. */
function fakeClient() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const ready = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  const listeners = new Set<(d: MainnetDemo | null) => void>();
  const client: DemoSource & { mainnetDemo: MainnetDemo | null } = {
    mainnetDemo: null,
    ready,
    on: (_e, l) => listeners.add(l),
    off: (_e, l) => listeners.delete(l),
  };
  return {
    client,
    listeners,
    resolve,
    reject,
    change(d: MainnetDemo | null) {
      client.mainnetDemo = d;
      for (const l of listeners) l(d);
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('watchMainnetDemo', () => {
  it('says "checking" until the vault is ready, then "off" when Hana announced nothing', async () => {
    const f = fakeClient();
    const seen: DemoState[] = [];
    watchMainnetDemo(f.client, (s) => seen.push(s));
    expect(seen).toEqual([{ status: 'checking' }]);
    f.resolve();
    await flush();
    expect(seen.at(-1)).toEqual({ status: 'off' });
  });

  it('is "on" with the rules as soon as the vault announces them (before ready), and follows changes', async () => {
    const f = fakeClient();
    const seen: DemoState[] = [];
    watchMainnetDemo(f.client, (s) => seen.push(s));
    f.change(DEMO);
    expect(seen.at(-1)).toEqual({ status: 'on', demo: DEMO });
    f.resolve();
    await flush();
    expect(seen.at(-1)).toEqual({ status: 'on', demo: DEMO });
    f.change(null); // Hana turned it off
    expect(seen.at(-1)).toEqual({ status: 'off' });
  });

  it('starts from what the client already holds', () => {
    const f = fakeClient();
    f.client.mainnetDemo = DEMO;
    const seen: DemoState[] = [];
    watchMainnetDemo(f.client, (s) => seen.push(s));
    expect(seen).toEqual([{ status: 'on', demo: DEMO }]);
  });

  it('says "unknown" when Hana didn’t load', async () => {
    const f = fakeClient();
    const seen: DemoState[] = [];
    watchMainnetDemo(f.client, (s) => seen.push(s));
    f.reject(new HanaError('vault_unavailable', 'x', { reason: 'no_answer' }));
    await flush();
    expect(seen.at(-1)).toEqual({ status: 'unknown' });
  });

  it('stops listening when unsubscribed', async () => {
    const f = fakeClient();
    const seen: DemoState[] = [];
    const stop = watchMainnetDemo(f.client, (s) => seen.push(s));
    expect(f.listeners.size).toBe(1);
    stop();
    expect(f.listeners.size).toBe(0);
    f.resolve();
    await flush();
    expect(seen).toEqual([{ status: 'checking' }]);
  });
});

describe('demoRules and demoAllows', () => {
  it('reads the networks, the cap and the price table dates', () => {
    expect(demoRules(DEMO)).toEqual({
      networks: ['Base (8453)', 'Stellar (public network)'],
      base: true,
      stellar: true,
      capUsd: 9.99,
      capText: '$9.99',
      pricesReviewedAt: '2026-11-06',
      pricesValidUntil: new Date(Date.UTC(2026, 11, 21)),
    });
  });

  it('allows a chain only when Hana names it', () => {
    const stellarOnly: DemoState = { status: 'on', demo: { ...DEMO, evmChains: [] } };
    expect(demoAllows(stellarOnly, 'base')).toBe(false);
    expect(demoAllows(stellarOnly, 'stellar')).toBe(true);
    expect(demoAllows({ status: 'on', demo: DEMO }, 'base')).toBe(true);
    expect(demoAllows({ status: 'off' }, 'stellar')).toBe(false);
    expect(demoAllows({ status: 'checking' }, 'base')).toBeNull();
    expect(demoAllows({ status: 'unknown' }, 'base')).toBeNull();
  });
});

describe('refusalText', () => {
  const on: DemoState = { status: 'on', demo: DEMO };
  const refusal = (reason: string, extra: Record<string, unknown> = {}) => new ProviderRpcError(4100, 'refused', { code: 4100, reason, ...extra });

  it('says over the cap with Hana’s value against the cap', () => {
    const t = refusalText(refusal('mainnet_demo_over_cap', { usd: '$12.40', capUsd: '$9.99' }), on, 'base')!;
    expect(t.tone).toBe('warn');
    expect(t.title).toBe('Over Hana’s mainnet demo limit.');
    expect(t.body).toMatch(/^Hana values this request at \$12\.40; its mainnet demo signs at most \$9\.99 per transaction, fee included\./);
    expect(t.body).toMatch(/own, deliberately high prices/);
  });

  it('explains mainnet_not_allowed by the demo’s state', () => {
    const off = refusalText(refusal('mainnet_not_allowed'), { status: 'off' }, 'stellar')!;
    expect(off.title).toBe('Mainnet signing is off for this app.');
    expect(off.body).toMatch(/Hana says it is off right now/);
    const checking = refusalText(refusal('mainnet_not_allowed'), { status: 'checking' }, 'stellar')!;
    expect(checking.body).not.toMatch(/Hana says it is off/);
    const other = refusalText(refusal('mainnet_not_allowed'), on, 'base')!;
    expect(other.tone).toBe('error');
    expect(other.body).toMatch(/Base \(8453\) and Stellar \(public network\) only/);
  });

  it('has words for each of the demo’s refusals', () => {
    expect(refusalText(refusal('mainnet_demo_unknown_call'), on, 'base')!.title).toBe('Hana couldn’t value this request.');
    expect(refusalText(refusal('mainnet_demo_unpriced'), on, 'stellar')!.body).toMatch(/ETH, XLM, USDC and EURC/);
    expect(refusalText(refusal('mainnet_demo_prices_stale'), on, 'base')!.title).toMatch(/expired/);
    const unconfirmed = new HanaError('api_unavailable', 'x', { reason: 'mainnet_demo_unconfirmed' });
    expect(refusalText(unconfirmed, on, 'stellar')!.tone).toBe('warn');
  });

  it('leaves every other error to the generic notice', () => {
    expect(refusalText(new ProviderRpcError(4001, 'closed', { code: 'user_rejected' }), on, 'base')).toBeNull();
    expect(refusalText(new Error('boom'), on, 'base')).toBeNull();
  });
});
