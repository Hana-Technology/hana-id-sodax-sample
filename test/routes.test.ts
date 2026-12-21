import { describe, expect, it } from 'vitest';
import {
  canBridge,
  destinationChains,
  findRoute,
  isOffered,
  offeredRoutes,
  payTokens,
  receiveTokens,
  ROUTES,
  sourceChains,
} from '../src/swap/routes';
import { DEMO_CHAINS, DEMO_TOKENS, isBridgePair, PAGE_CHAINS, tokenById, tokensOn, type DemoChain } from '../src/tokens';

const t = tokenById;
const key = (from: DemoChain, to: DemoChain, flow: string) => `${from}>${to}:${flow}`;
const has = (from: DemoChain, to: DemoChain, flow: 'swap' | 'bridge') => ROUTES.some((r) => r.from === from && r.to === to && r.flow === flow);

describe('ROUTES: the M7 plan’s table', () => {
  it('has each route once', () => {
    const keys = ROUTES.map((r) => key(r.from, r.to, r.flow));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('pins which routes are live (no entry or S1 owed) and which wait', () => {
    const live = ROUTES.filter((r) => r.live).map((r) => key(r.from, r.to, r.flow));
    expect(live.sort()).toEqual(
      [
        'base>stellar:swap', 'stellar>base:swap', 'base>stellar:bridge', 'stellar>base:bridge',
        'base>solana:swap', 'stellar>solana:swap', 'base>sui:swap', 'stellar>sui:swap',
        'base>solana:bridge', 'stellar>solana:bridge', 'base>sui:bridge', 'stellar>sui:bridge',
        // Sonic (S6): swaps and the USDC bridge, both ways with Base and Stellar.
        'base>sonic:swap', 'sonic>base:swap', 'stellar>sonic:swap', 'sonic>stellar:swap',
        'base>sonic:bridge', 'sonic>base:bridge', 'stellar>sonic:bridge', 'sonic>stellar:bridge',
      ].sort(),
    );
    for (const r of ROUTES) expect(r.live).toBe(r.waitsFor.length === 0);
  });

  it('makes every route from Sui wait on Sui’s own entry, and its swaps on S1 too', () => {
    for (const r of ROUTES.filter((x) => x.from === 'sui')) {
      expect(r.waitsFor).toContain(r.flow === 'bridge' ? 'sodax-sui-bridge' : 'sodax-sui-swap');
      expect(r.waitsFor.includes('S1')).toBe(r.flow === 'swap');
    }
    expect(ROUTES.filter((x) => x.from === 'sui').map((r) => key(r.from, r.to, r.flow)).sort()).toEqual(
      ['sui>base:bridge', 'sui>stellar:bridge', 'sui>solana:bridge', 'sui>base:swap', 'sui>stellar:swap', 'sui>solana:swap'].sort(),
    );
  });

  it('makes every route from Solana wait on both ends’ entries, and its swaps on S1 too', () => {
    for (const r of ROUTES.filter((x) => x.from === 'solana')) {
      expect(r.waitsFor).toContain(`sodax-solana-${r.flow}`);
      expect(r.waitsFor).toContain(`sodax-${r.to}-${r.flow}`);
      expect(r.waitsFor.includes('S1')).toBe(r.flow === 'swap');
    }
  });

  it('lists each network’s own tokens on a swap, and USDC only on a bridge', () => {
    for (const r of ROUTES) {
      if (r.flow === 'swap') {
        expect(r.pay).toEqual(tokensOn(r.from).map((x) => x.symbol));
        expect(r.receive).toEqual(tokensOn(r.to).map((x) => x.symbol));
      } else {
        expect(r.pay).toEqual(['USDC']);
        expect(r.receive).toEqual(['USDC']);
        expect(isBridgePair(t(`${r.from}:USDC`), t(`${r.to}:USDC`))).toBe(true);
      }
    }
  });
});

describe('ROUTES: what Journear refuses is absent', () => {
  it('has no route within one network (Solana ⇄ Solana, Sui ⇄ Sui, …)', () => {
    for (const r of ROUTES) expect(r.from).not.toBe(r.to);
    expect(findRoute(t('solana:SOL'), t('solana:USDC'), 'swap')).toBeUndefined();
    expect(findRoute(t('sui:SUI'), t('sui:USDC'), 'swap')).toBeUndefined();
  });

  it('bridges Solana USDC to Sui USDC (hana-id M6h), waiting on both ends’ bridge entries', () => {
    expect(findRoute(t('solana:USDC'), t('sui:USDC'), 'bridge')).toMatchObject({ live: false, waitsFor: ['sodax-solana-bridge', 'sodax-sui-bridge'] });
    expect(canBridge(t('solana:USDC'), t('sui:USDC'))).toBe(true);
    expect(findRoute(t('solana:USDC'), t('sui:USDC'), 'swap')).toMatchObject({ live: false });
    // The other way is a bridge too (waiting on Sui's entry only).
    expect(findRoute(t('sui:USDC'), t('solana:USDC'), 'bridge')).toMatchObject({ waitsFor: ['sodax-sui-bridge'] });
  });

  it('has no EURC on Solana or Sui', () => {
    for (const r of ROUTES) {
      if (r.from === 'solana' || r.from === 'sui') expect(r.pay).not.toContain('EURC');
      if (r.to === 'solana' || r.to === 'sui') expect(r.receive).not.toContain('EURC');
    }
    expect(DEMO_TOKENS.filter((x) => (x.chain === 'solana' || x.chain === 'sui') && x.symbol === 'EURC')).toEqual([]);
  });

  // Sonic ⇄ Solana and Sonic ⇄ Sui are held back (D1204: the first Sonic switch-on is Base, Arbitrum, Stellar and Sonic).
  const heldBack = (a: DemoChain, b: DemoChain) => (a === 'sonic' && (b === 'solana' || b === 'sui')) || (b === 'sonic' && (a === 'solana' || a === 'sui'));

  it('has every other ordered pair of networks, both swap and bridge', () => {
    let pairs = 0;
    for (const from of DEMO_CHAINS)
      for (const to of DEMO_CHAINS) {
        if (from === to) continue;
        expect(has(from, to, 'swap')).toBe(!heldBack(from, to));
        expect(has(from, to, 'bridge')).toBe(!heldBack(from, to));
        if (!heldBack(from, to)) pairs++;
      }
    expect(ROUTES).toHaveLength(2 * pairs);
  });
});

describe('findRoute and canBridge', () => {
  it('finds a route only for tokens it lists', () => {
    expect(findRoute(t('base:ETH'), t('solana:SOL'), 'swap')).toMatchObject({ from: 'base', to: 'solana', live: true });
    expect(findRoute(t('base:ETH'), t('solana:SOL'), 'bridge')).toBeUndefined();
    expect(findRoute(t('base:EURC'), t('sui:USDC'), 'swap')).toMatchObject({ live: true });
  });

  it('bridges USDC ⇄ USDC only, where there is a bridge route', () => {
    expect(canBridge(t('base:USDC'), t('stellar:USDC'))).toBe(true);
    expect(canBridge(t('stellar:USDC'), t('sui:USDC'))).toBe(true);
    expect(canBridge(t('base:EURC'), t('stellar:EURC'))).toBe(false);
    expect(canBridge(t('base:ETH'), t('solana:USDC'))).toBe(false);
  });
});

describe('what the page offers', () => {
  it('offers Base, Stellar and Sonic, every way round, until the Tech Lead answers which Solana and Sui routes to show', () => {
    expect(PAGE_CHAINS).toEqual(['base', 'stellar', 'sonic']);
    const pairs = ['base>stellar', 'stellar>base', 'base>sonic', 'sonic>base', 'stellar>sonic', 'sonic>stellar'];
    expect(offeredRoutes().map((r) => key(r.from, r.to, r.flow)).sort()).toEqual(pairs.flatMap((p) => [`${p}:bridge`, `${p}:swap`]).sort());
    expect(sourceChains()).toEqual(['base', 'stellar', 'sonic']);
    expect(destinationChains('base')).toEqual(['stellar', 'sonic']);
    expect(destinationChains('stellar')).toEqual(['base', 'sonic']);
    expect(destinationChains('sonic')).toEqual(['base', 'stellar']);
    expect(destinationChains('solana')).toEqual([]);
    expect(isOffered(t('base:ETH'), t('solana:SOL'))).toBe(false);
    expect(isOffered(t('base:ETH'), t('stellar:XLM'))).toBe(true);
  });

  it('lists every token of the two networks in the selects, as before', () => {
    expect(payTokens('base', 'stellar').map((x) => x.id)).toEqual(tokensOn('base').map((x) => x.id));
    expect(receiveTokens('base', 'stellar').map((x) => x.id)).toEqual(tokensOn('stellar').map((x) => x.id));
    expect(payTokens('base', 'solana')).toEqual([]);
  });

  it('with every network, offers only the live routes: payouts to Solana and Sui, nothing from them', () => {
    const all = DEMO_CHAINS;
    expect(sourceChains(all)).toEqual(['base', 'stellar', 'sonic']);
    expect(destinationChains('base', all)).toEqual(['stellar', 'sonic', 'solana', 'sui']);
    expect(destinationChains('sonic', all)).toEqual(['base', 'stellar']);
    expect(destinationChains('sui', all)).toEqual([]);
    expect(receiveTokens('stellar', 'solana', all).map((x) => x.symbol)).toEqual(['SOL', 'USDC']);
    expect(receiveTokens('base', 'sui', all).map((x) => x.symbol)).toEqual(['SUI', 'USDC']);
  });
});
