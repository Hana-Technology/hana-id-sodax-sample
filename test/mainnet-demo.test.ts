import { HanaError, ProviderRpcError, type MainnetDemo } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { closedChains, closedChainsLine, demoAllows, demoNetworks, isDemoOff, refusalText, type DemoView } from '../src/sodax/mainnetDemo';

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

describe('demoNetworks and demoAllows', () => {
  it('reads the networks the demo names', () => {
    expect(demoNetworks(DEMO)).toEqual({ base: true, arbitrum: false, stellar: true, sonic: false });
  });

  it('reads Sonic (146), named to SDK 0.10.0 and later', () => {
    expect(demoAllows({ demo: { ...DEMO, evmChains: [8453, 146] }, known: true }, 'sonic')).toBe(true);
    expect(demoAllows(on, 'sonic')).toBe(false);
    expect(demoAllows(notKnown, 'sonic')).toBeNull();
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

  it('over the limit: one sentence, with the limit when Journear names it', () => {
    expect(refusalText(refusal('mainnet_demo_over_cap', { usd: '$12.40', capUsd: '$9.99' }), on, 'base')).toMatchObject({ tone: 'error', title: 'This is over the $9.99 limit per transaction.', body: '' });
    expect(refusalText(refusal('mainnet_demo_over_cap'), on, 'base')!.title).toBe('This is over the limit per transaction.');
  });

  it('explains mainnet_not_allowed by the demo’s state', () => {
    expect(refusalText(refusal('mainnet_not_allowed'), off, 'stellar')).toMatchObject({ title: 'Mainnet signing is off for this app.', body: 'Ask Journear to turn it on.' });
    expect(refusalText(refusal('mainnet_not_allowed'), on, 'sonic')!.title).toBe('Journear doesn’t sign on Sonic for this app yet.');
    expect(refusalText(refusal('mainnet_not_allowed'), on, 'base')!.title).toBe('Journear refused this request.');
  });

  it('says every other refusal plainly', () => {
    for (const reason of ['mainnet_demo_unknown_call', 'mainnet_demo_unpriced', 'mainnet_demo_prices_stale', 'mainnet_demo_wrong_destination'])
      expect(refusalText(refusal(reason), on, 'base')).toMatchObject({ tone: 'error', title: 'Journear refused this request.', body: 'Nothing was signed.' });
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
    expect(refusalText(unknown, on, 'base')!.title).toBe('Journear refused this request.');
    expect(refusalText(unknown, on, 'base', 'swap')!.title).toBe('Journear refused this request.');
  });

  it('leaves the other refusals alone in bridge mode', () => {
    const cap = new ProviderRpcError(4100, 'refused', { code: 4100, reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' });
    expect(refusalText(cap, on, 'base', 'bridge')!.title).toBe('This is over the $9.99 limit per transaction.');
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
