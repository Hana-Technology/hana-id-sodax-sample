import { describe, expect, it } from 'vitest';
import {
  canBridge,
  destinationChains,
  findRoute,
  isOffered,
  offeredRoutes,
  payTokens,
  receiveTokens,
  receiveTokensFor,
  ROUTES,
  sourceChains,
  USDT_GATE,
} from '../src/sodax/routes';
import { DEMO_CHAINS, DEMO_TOKENS, isBridgePair, PAGE_CHAINS, tokenById, tokensOn, type DemoChain } from '../src/sodax/tokens';

const t = tokenById;
const key = (from: DemoChain, to: DemoChain, flow: string) => `${from}>${to}:${flow}`;
/** A route's key, with the bridged symbol for a USDT bridge (USDC and USDT bridges share their two networks). */
const keyOf = (r: (typeof ROUTES)[number]) => key(r.from, r.to, r.flow) + (r.flow === 'bridge' && r.pay[0] !== 'USDC' ? `:${r.pay[0]}` : '');
const OPEN = [USDT_GATE];
const has = (from: DemoChain, to: DemoChain, flow: 'swap' | 'bridge') => ROUTES.some((r) => r.from === from && r.to === to && r.flow === flow);

describe('ROUTES: the M7 plan’s table', () => {
  it('has each route once', () => {
    const keys = ROUTES.map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('pins which routes are live (no entry or S1 owed) and which wait', () => {
    const live = ROUTES.filter((r) => r.live).map(keyOf);
    expect(live.sort()).toEqual(
      [
        'base>stellar:swap', 'stellar>base:swap', 'base>stellar:bridge', 'stellar>base:bridge',
        'base>solana:swap', 'stellar>solana:swap', 'base>sui:swap', 'stellar>sui:swap',
        'base>solana:bridge', 'stellar>solana:bridge', 'base>sui:bridge', 'stellar>sui:bridge',
        // Sonic (S6): swaps and the USDC bridge, both ways with Base and Stellar.
        'base>sonic:swap', 'sonic>base:swap', 'stellar>sonic:swap', 'sonic>stellar:swap',
        'base>sonic:bridge', 'sonic>base:bridge', 'stellar>sonic:bridge', 'sonic>stellar:bridge',
        // Arbitrum (42161), as Base: swaps with Base, Stellar and Sonic both ways, and the USDC bridge with each.
        'arbitrum>base:swap', 'base>arbitrum:swap', 'arbitrum>stellar:swap', 'stellar>arbitrum:swap', 'arbitrum>sonic:swap', 'sonic>arbitrum:swap',
        'arbitrum>base:bridge', 'base>arbitrum:bridge', 'arbitrum>stellar:bridge', 'stellar>arbitrum:bridge', 'arbitrum>sonic:bridge', 'sonic>arbitrum:bridge',
      ].sort(),
    );
    for (const r of ROUTES) expect(r.live).toBe(r.waitsFor.length === 0);
  });

  it('has the USDT bridge between Base, Arbitrum and Sonic, every way round, waiting only for Journear’s USDT listing', () => {
    const usdt = ROUTES.filter((r) => r.pay.includes('USDT') && r.flow === 'bridge');
    expect(usdt.map((r) => key(r.from, r.to, r.flow)).sort()).toEqual(
      ['base>sonic', 'sonic>base', 'arbitrum>sonic', 'sonic>arbitrum', 'base>arbitrum', 'arbitrum>base'].map((p) => `${p}:bridge`).sort(),
    );
    for (const r of usdt) expect(r).toMatchObject({ pay: ['USDT'], receive: ['USDT'], live: false, waitsFor: [USDT_GATE] });
    // Nothing else waits for it, and no USDT bridge touches Stellar (it has no USDT).
    expect(ROUTES.filter((r) => r.waitsFor.includes(USDT_GATE))).toEqual(usdt);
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

  it('lists each network’s own tokens on a swap (never the bridge-only USDT), and one symbol on a bridge', () => {
    const swapped = (c: DemoChain) => tokensOn(c).filter((x) => !x.bridgeOnly).map((x) => x.symbol);
    for (const r of ROUTES) {
      if (r.flow === 'swap') {
        expect(r.pay).toEqual(swapped(r.from));
        expect(r.receive).toEqual(swapped(r.to));
      } else {
        expect(r.receive).toEqual(r.pay);
        expect(['USDC', 'USDT']).toContain(r.pay[0]);
        expect(r.pay).toHaveLength(1);
        expect(isBridgePair(t(`${r.from}:${r.pay[0]}`), t(`${r.to}:${r.pay[0]}`))).toBe(true);
      }
    }
    // Base's and Arbitrum's USDT are swapped nowhere; Sonic's is.
    expect(findRoute(t('base:USDT'), t('sonic:S'), 'swap')).toBeUndefined();
    expect(findRoute(t('sonic:S'), t('arbitrum:USDT'), 'swap')).toBeUndefined();
    expect(findRoute(t('sonic:USDT'), t('arbitrum:ETH'), 'swap')).toMatchObject({ live: true });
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
  // Arbitrum ⇄ Solana and Sui are left out too: nothing new for Solana and Sui while they are paused.
  const solSui = (c: DemoChain) => c === 'solana' || c === 'sui';
  const heldBack = (a: DemoChain, b: DemoChain) => ((a === 'sonic' || a === 'arbitrum') && solSui(b)) || ((b === 'sonic' || b === 'arbitrum') && solSui(a));

  it('has every other ordered pair of networks, both swap and bridge, plus the six USDT bridges', () => {
    let pairs = 0;
    for (const from of DEMO_CHAINS)
      for (const to of DEMO_CHAINS) {
        if (from === to) continue;
        expect(has(from, to, 'swap')).toBe(!heldBack(from, to));
        expect(has(from, to, 'bridge')).toBe(!heldBack(from, to));
        if (!heldBack(from, to)) pairs++;
      }
    expect(ROUTES).toHaveLength(2 * pairs + 6);
  });

  it('adds nothing for Solana and Sui: no route between Arbitrum and either, either way', () => {
    for (const r of ROUTES) expect(r.from === 'arbitrum' || r.to === 'arbitrum' ? !solSui(r.from) && !solSui(r.to) : true).toBe(true);
    expect(findRoute(t('arbitrum:ETH'), t('solana:SOL'), 'swap')).toBeUndefined();
    expect(findRoute(t('sui:USDC'), t('arbitrum:USDC'), 'bridge')).toBeUndefined();
    // The same 20 rows as before Arbitrum: 8 payouts from Base and Stellar, 6 from Sui, 6 from Solana.
    expect(ROUTES.filter((r) => solSui(r.from) || solSui(r.to))).toHaveLength(20);
  });

  it('has no EURC on Arbitrum', () => {
    for (const r of ROUTES) {
      if (r.from === 'arbitrum') expect(r.pay).not.toContain('EURC');
      if (r.to === 'arbitrum') expect(r.receive).not.toContain('EURC');
    }
  });
});

describe('findRoute and canBridge', () => {
  it('finds a route only for tokens it lists', () => {
    expect(findRoute(t('base:ETH'), t('solana:SOL'), 'swap')).toMatchObject({ from: 'base', to: 'solana', live: true });
    expect(findRoute(t('base:ETH'), t('solana:SOL'), 'bridge')).toBeUndefined();
    expect(findRoute(t('base:EURC'), t('sui:USDC'), 'swap')).toMatchObject({ live: true });
  });

  it('bridges USDT ⇄ USDT between Base, Arbitrum and Sonic (offered or not), never to Stellar', () => {
    expect(canBridge(t('base:USDT'), t('arbitrum:USDT'))).toBe(true);
    expect(canBridge(t('sonic:USDT'), t('arbitrum:USDT'))).toBe(true);
    expect(canBridge(t('base:USDT'), t('sonic:USDC'))).toBe(false);
  });

  it('bridges USDC ⇄ USDC only, where there is a bridge route', () => {
    expect(canBridge(t('base:USDC'), t('stellar:USDC'))).toBe(true);
    expect(canBridge(t('stellar:USDC'), t('sui:USDC'))).toBe(true);
    expect(canBridge(t('base:EURC'), t('stellar:EURC'))).toBe(false);
    expect(canBridge(t('base:ETH'), t('solana:USDC'))).toBe(false);
  });
});

describe('what the page offers', () => {
  it('offers Base, Arbitrum, Stellar and Sonic, every way round, until the Tech Lead answers which Solana and Sui routes to show', () => {
    expect(PAGE_CHAINS).toEqual(['base', 'arbitrum', 'stellar', 'sonic']);
    const pairs = PAGE_CHAINS.flatMap((a) => PAGE_CHAINS.filter((b) => b !== a).map((b) => `${a}>${b}`));
    expect(pairs).toHaveLength(12);
    expect(offeredRoutes().map(keyOf).sort()).toEqual(pairs.flatMap((p) => [`${p}:bridge`, `${p}:swap`]).sort());
    expect(sourceChains()).toEqual(['base', 'arbitrum', 'stellar', 'sonic']);
    expect(destinationChains('base')).toEqual(['arbitrum', 'stellar', 'sonic']);
    expect(destinationChains('arbitrum')).toEqual(['base', 'stellar', 'sonic']);
    expect(destinationChains('stellar')).toEqual(['base', 'arbitrum', 'sonic']);
    expect(destinationChains('sonic')).toEqual(['base', 'arbitrum', 'stellar']);
    expect(destinationChains('solana')).toEqual([]);
    expect(isOffered(t('base:ETH'), t('solana:SOL'))).toBe(false);
    expect(isOffered(t('base:ETH'), t('stellar:XLM'))).toBe(true);
  });

  it('lists every token of the two networks in the selects, as before, but the bridge-only USDT', () => {
    expect(payTokens('base', 'stellar').map((x) => x.id)).toEqual(['base:ETH', 'base:USDC', 'base:EURC']);
    expect(receiveTokens('base', 'stellar').map((x) => x.id)).toEqual(tokensOn('stellar').map((x) => x.id));
    expect(payTokens('base', 'solana')).toEqual([]);
    expect(payTokens('arbitrum', 'stellar').map((x) => x.id)).toEqual(['arbitrum:ETH', 'arbitrum:USDC']);
    expect(receiveTokens('stellar', 'arbitrum').map((x) => x.id)).toEqual(['arbitrum:ETH', 'arbitrum:USDC']);
    expect(payTokens('arbitrum', 'sonic').map((x) => x.symbol)).toEqual(['ETH', 'USDC']);
    expect(receiveTokens('arbitrum', 'sonic').map((x) => x.symbol)).toEqual(['S', 'wS', 'USDC', 'USDT', 'WETH']);
  });

  it('hides the USDT bridge until its gate is open, then offers it between Base, Arbitrum and Sonic only', () => {
    // Closed (the default): no Base or Arbitrum USDT anywhere, and Sonic's USDT reaches only swap outputs.
    for (const c of PAGE_CHAINS)
      for (const d of PAGE_CHAINS) {
        if (c === d) continue;
        expect([...payTokens(c, d), ...receiveTokens(c, d)].filter((x) => x.bridgeOnly)).toEqual([]);
      }
    expect(receiveTokensFor(t('sonic:USDT'), 'base').map((x) => x.id)).toEqual(['base:ETH', 'base:USDC', 'base:EURC']);
    expect(isOffered(t('base:USDT'), t('arbitrum:USDT'))).toBe(false);
    expect(isOffered(t('sonic:USDT'), t('base:USDT'))).toBe(false);
    // Open.
    const usdt = offeredRoutes(PAGE_CHAINS, OPEN).filter((r) => r.pay.includes('USDT') && r.flow === 'bridge');
    expect(usdt).toHaveLength(6);
    expect(isOffered(t('base:USDT'), t('arbitrum:USDT'), PAGE_CHAINS, OPEN)).toBe(true);
    expect(isOffered(t('arbitrum:USDT'), t('sonic:USDT'), PAGE_CHAINS, OPEN, 'bridge')).toBe(true);
    expect(isOffered(t('arbitrum:USDT'), t('sonic:USDT'), PAGE_CHAINS, OPEN, 'swap')).toBe(false);
    expect(payTokens('base', 'arbitrum', PAGE_CHAINS, OPEN).map((x) => x.id)).toEqual(['base:ETH', 'base:USDC', 'base:EURC', 'base:USDT']);
    expect(payTokens('base', 'stellar', PAGE_CHAINS, OPEN).map((x) => x.id)).toEqual(['base:ETH', 'base:USDC', 'base:EURC']);
    // Base's USDT reaches only USDT; Sonic's USDT reaches USDT on Base once open, besides what it swaps to.
    expect(receiveTokensFor(t('base:USDT'), 'sonic', PAGE_CHAINS, OPEN).map((x) => x.id)).toEqual(['sonic:USDT']);
    expect(receiveTokensFor(t('base:USDT'), 'stellar', PAGE_CHAINS, OPEN)).toEqual([]);
    expect(receiveTokensFor(t('sonic:USDT'), 'base', PAGE_CHAINS, OPEN).map((x) => x.id)).toEqual(['base:ETH', 'base:USDC', 'base:EURC', 'base:USDT']);
    // The networks themselves don't change: every pair already has a route.
    expect(sourceChains(PAGE_CHAINS, OPEN)).toEqual(sourceChains());
    // An unknown gate opens nothing.
    expect(offeredRoutes(PAGE_CHAINS, ['something-else'])).toEqual(offeredRoutes());
  });

  it('with every network, offers only the live routes: payouts to Solana and Sui, nothing from them', () => {
    const all = DEMO_CHAINS;
    expect(sourceChains(all)).toEqual(['base', 'arbitrum', 'stellar', 'sonic']);
    expect(destinationChains('base', all)).toEqual(['arbitrum', 'stellar', 'sonic', 'solana', 'sui']);
    expect(destinationChains('arbitrum', all)).toEqual(['base', 'stellar', 'sonic']);
    expect(destinationChains('sonic', all)).toEqual(['base', 'arbitrum', 'stellar']);
    expect(destinationChains('sui', all)).toEqual([]);
    expect(receiveTokens('stellar', 'solana', all).map((x) => x.symbol)).toEqual(['SOL', 'USDC']);
    expect(receiveTokens('base', 'sui', all).map((x) => x.symbol)).toEqual(['SUI', 'USDC']);
  });
});

describe('a route with more than one gate', () => {
  const chains: DemoChain[] = ['solana', 'stellar'];
  const has = (open: string[], flow: string) => offeredRoutes(chains, open).some((r) => key(r.from, r.to, r.flow) === key('solana', 'stellar', flow));

  it('opens only when every one of its gates is open, not just one of them', () => {
    // Solana → Stellar bridge: two gates.
    expect(has([], 'bridge')).toBe(false);
    expect(has(['sodax-solana-bridge'], 'bridge')).toBe(false);
    expect(has(['sodax-stellar-bridge'], 'bridge')).toBe(false);
    expect(has(['sodax-solana-bridge', 'sodax-stellar-bridge'], 'bridge')).toBe(true);
    // The swap: three gates; two of them are not enough.
    expect(has(['sodax-solana-swap', 'sodax-stellar-swap'], 'swap')).toBe(false);
    expect(has(['sodax-solana-swap', 'sodax-stellar-swap', 'S1'], 'swap')).toBe(true);
    expect(isOffered(t('solana:USDC'), t('stellar:USDC'), chains, ['sodax-solana-bridge'], 'bridge')).toBe(false);
  });
});

describe('the page’s starting pair', () => {
  it('Base ETH → Stellar USDC is offered with every gate shut (a closed pair resets to it, so it must never be gated)', () => {
    expect(isOffered(t('base:ETH'), t('stellar:USDC'))).toBe(true);
    expect(isOffered(t('base:ETH'), t('stellar:USDC'), PAGE_CHAINS, [])).toBe(true);
  });
});
