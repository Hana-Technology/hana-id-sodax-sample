import { HanaError, ProviderRpcError, type MainnetDemo } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { closedChains, closedChainsLine, demoAllows, demoRules, isDemoOff, refusalText, type DemoView } from '../src/hana/mainnetDemo';

const DEMO: MainnetDemo = {
  evmChains: [8453],
  stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015',
  txCapUsdMicros: '9990000',
  txCapUsd: '9.99',
  pricesReviewedAt: '2026-11-06',
  pricesValidUntilMs: Date.UTC(2026, 11, 21),
  prices: {
    source: 'live',
    atMs: Date.UTC(2026, 10, 9, 12, 0),
    assets: {
      ETH: { usd: '2251.7985', usdMicros: '2251798500', source: 'live' },
      XLM: { usd: '0.315', usdMicros: '315000', source: 'live' },
      USDC: { usd: '1.05', usdMicros: '1050000', source: 'live' },
      EURC: { usd: '1.2285', usdMicros: '1228500', source: 'live' },
    },
  },
};
const on: DemoView = { demo: DEMO, known: true };
const off: DemoView = { demo: null, known: true };
const notKnown: DemoView = { demo: null, known: false };

describe('isDemoOff: off is not the same as not known yet', () => {
  it('is off only once known', () => {
    expect(isDemoOff(off)).toBe(true);
    expect(isDemoOff(notKnown)).toBe(false);
    expect(isDemoOff(on)).toBe(false);
    expect(isDemoOff({ demo: DEMO, known: false })).toBe(false); // the vault announces the demo before ready
  });
});

describe('demoRules and demoAllows', () => {
  it('reads the networks, the cap, the dates and the prices in force', () => {
    expect(demoRules(DEMO)).toEqual({
      networks: ['Base (8453)', 'Stellar (public network)'],
      base: true,
      arbitrum: false,
      stellar: true,
      sonic: false,
      capUsd: 9.99,
      capText: '$9.99',
      pricesReviewedAt: '2026-11-06',
      pricesValidUntil: new Date(Date.UTC(2026, 11, 21)),
      prices: [
        { symbol: 'ETH', usd: 2251.7985, source: 'live' },
        { symbol: 'XLM', usd: 0.315, source: 'live' },
        { symbol: 'USDC', usd: 1.05, source: 'live' },
        { symbol: 'EURC', usd: 1.2285, source: 'live' },
      ],
      pricesSource: 'live',
      pricesAt: new Date(Date.UTC(2026, 10, 9, 12, 0)),
    });
  });

  it('reads Sonic (146) and the eight-asset book an SDK 0.10.0 is sent', () => {
    const assets = { ...DEMO.prices!.assets, S: { usd: '0.0247', usdMicros: '24700', source: 'live' }, USDT: { usd: '1', usdMicros: '1000000', source: 'fixed' } };
    const sonicDemo = { ...DEMO, evmChains: [8453, 146], prices: { ...DEMO.prices!, assets } } as unknown as MainnetDemo;
    const rules = demoRules(sonicDemo);
    expect(rules).toMatchObject({ networks: ['Base (8453)', 'Sonic (146)', 'Stellar (public network)'], base: true, sonic: true });
    expect(rules.prices?.map((p) => p.symbol)).toEqual(['ETH', 'XLM', 'USDC', 'EURC', 'S', 'USDT']);
    expect(demoAllows({ demo: sonicDemo, known: true }, 'sonic')).toBe(true);
    // A demo without 146 (every SDK before 0.10.0 is shown this one) doesn't sign on Sonic.
    expect(demoAllows(on, 'sonic')).toBe(false);
    expect(demoAllows(notKnown, 'sonic')).toBeNull();
  });

  it('has no prices with a vault that doesn’t send them', () => {
    expect(demoRules({ ...DEMO, prices: null })).toMatchObject({ prices: null, pricesSource: null, pricesAt: null });
  });

  it('allows a chain only when Journear names it', () => {
    const stellarOnly: DemoView = { demo: { ...DEMO, evmChains: [] }, known: true };
    expect(demoAllows(stellarOnly, 'base')).toBe(false);
    expect(demoAllows(stellarOnly, 'stellar')).toBe(true);
    expect(demoAllows(on, 'base')).toBe(true);
    expect(demoAllows(off, 'stellar')).toBe(false);
    expect(demoAllows(notKnown, 'base')).toBeNull();
  });
});

describe('refusalText', () => {
  const refusal = (reason: string, extra: Record<string, unknown> = {}) => new ProviderRpcError(4100, 'refused', { code: 4100, reason, ...extra });

  it('says over the cap with Journear’s value against the cap', () => {
    const t = refusalText(refusal('mainnet_demo_over_cap', { usd: '$12.40', capUsd: '$9.99' }), on, 'base')!;
    expect(t.tone).toBe('warn');
    expect(t.title).toBe('Over Journear’s mainnet demo limit.');
    expect(t.body).toMatch(/^Journear values this request at \$12\.40; its mainnet demo signs at most \$9\.99 per transaction, fee included\./);
    expect(t.body).toMatch(/maximum fee at its own prices/);
  });

  it('explains mainnet_not_allowed by the demo’s state', () => {
    const offText = refusalText(refusal('mainnet_not_allowed'), off, 'stellar')!;
    expect(offText.title).toBe('Mainnet signing is off for this app.');
    expect(offText.body).toMatch(/Journear says it is off right now/);
    const checking = refusalText(refusal('mainnet_not_allowed'), notKnown, 'stellar')!;
    expect(checking.body).not.toMatch(/Journear says it is off/);
    const other = refusalText(refusal('mainnet_not_allowed'), on, 'base')!;
    expect(other.tone).toBe('error');
    expect(other.body).toMatch(/Base \(8453\) and Stellar \(public network\) only/);
  });

  it('has words for each of the demo’s refusals', () => {
    expect(refusalText(refusal('mainnet_demo_wrong_destination'), on, 'base')!.title).toMatch(/wouldn’t reach your wallet/);
    expect(refusalText(refusal('mainnet_demo_unknown_call'), on, 'base')!.title).toBe('Journear couldn’t value this request.');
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

describe('refusalText: a bridge Journear can’t value yet', () => {
  const unknown = new ProviderRpcError(4100, 'refused', { code: 4100, reason: 'mainnet_demo_unknown_call' });

  it('USDC: says plainly that the bridge can’t be checked yet, and offers Swap', () => {
    const t = refusalText(unknown, on, 'base', 'bridge', 'USDC')!;
    expect(t.title).toBe('Journear can’t check this bridge yet.');
    expect(t.body).toBe('Nothing was signed and nothing moved. To move USDC now, choose Swap above.');
    // With no token named (older callers), the USDC line.
    expect(refusalText(unknown, on, 'base', 'bridge')!.body).toBe(t.body);
  });

  it('USDT: bridge-only, so no Swap to offer: try again later', () => {
    const t = refusalText(unknown, on, 'arbitrum', 'bridge', 'USDT')!;
    expect(t.title).toBe('Journear can’t check this bridge yet.');
    expect(t.body).toBe('Nothing was signed and nothing moved. USDT can only be bridged here, so try again later.');
    expect(t.body).not.toMatch(/Swap/);
  });

  it('keeps the plain wording for a swap', () => {
    expect(refusalText(unknown, on, 'base')!.title).toBe('Journear couldn’t value this request.');
    expect(refusalText(unknown, on, 'base', 'swap')!.title).toBe('Journear couldn’t value this request.');
  });

  it('leaves the other refusals alone in bridge mode', () => {
    const cap = new ProviderRpcError(4100, 'refused', { code: 4100, reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' });
    expect(refusalText(cap, on, 'base', 'bridge')!.title).toBe('Over Journear’s mainnet demo limit.');
  });
});

describe('closedChains: the networks shown as not available yet', () => {
  const PAGE = ['base', 'arbitrum', 'stellar', 'sonic'] as const;
  const naming = (evmChains: number[]): DemoView => ({ demo: { ...DEMO, evmChains }, known: true });

  it('follows the networks the demo names, so one opens once Journear names it', () => {
    expect(closedChains(naming([8453]), PAGE)).toEqual(['arbitrum', 'sonic']);
    expect(closedChains(naming([8453, 42161]), PAGE)).toEqual(['sonic']);
    expect(closedChains(naming([8453, 42161, 146]), PAGE)).toEqual([]);
    expect(closedChains({ demo: { ...DEMO, stellarNetworkPassphrase: 'other' }, known: true }, ['stellar'])).toEqual(['stellar']);
  });

  it('closes nothing while the demo is off or not known yet', () => {
    expect(closedChains(off, PAGE)).toEqual([]);
    expect(closedChains(notKnown, PAGE)).toEqual([]);
  });

  it('names them in one line', () => {
    expect(closedChainsLine([])).toBeNull();
    expect(closedChainsLine(['sonic'])).toBe('Sonic isn’t available yet.');
    expect(closedChainsLine(['arbitrum', 'sonic'])).toBe('Arbitrum and Sonic aren’t available yet.');
    expect(closedChainsLine(['base', 'arbitrum', 'sonic'])).toBe('Base, Arbitrum and Sonic aren’t available yet.');
  });
});
