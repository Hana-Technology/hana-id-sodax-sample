// The USDT bridge (D1214) and Arbitrum's USDC bridge to and from Sonic: when the form offers USDT (read from the SDK at
// runtime), the form's modes for it, and the click's owner check against what @sodax/sdk 2.4.0 itself builds (the hub
// calls from `sodax.bridge.buildBridgeData` and the source transaction from its spoke `deposit`, raw, simulation
// skipped). Built offline: fetch is blocked, so nothing reaches an RPC.
import { ChainKeys, encodeAddress, Sodax, type EvmRawTransaction, type RelayExtraData } from '@sodax/sdk';
import { knownToken } from '@hana-id/core';
import { fixedMainnetDemoPrices, mainnetDemoPricesForSdk, mainnetDemoState } from '@hana-id/core/mainnet-demo';
import type { MainnetDemo } from '@hana-id/web';
import { decodeAbiParameters, decodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BRIDGE_USDT, demoAllows, sdkListsUsdt, usdtBridgeOpen, type DemoView } from '../src/sodax/mainnetDemo';
import { checkBridgeBuiltFor, type BuiltBridge } from '../src/sodax/bridge';
import { flowMode, hasFlowChoice, pickPay, pickSource } from '../src/swap/flow';
import { bridgeTemplate, SODA_USDC_VAULT, SODA_USDT_VAULT, SONIC_USDT, USDC_HUB, USDT_HUB } from '../src/sodax/owner';
import { isOffered, payTokens, USDT_GATE } from '../src/sodax/routes';
import { PAGE_CHAINS, tokenById } from '../src/sodax/tokens';

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

const t = tokenById;
const OPEN = [USDT_GATE];

describe('the USDT bridge appears only when Journear’s listing has it', () => {
  const demo = (evmChains: number[], usdtPrice = true) =>
    ({
      evmChains,
      stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015',
      txCapUsd: '9.99',
      txCapUsdMicros: '9990000',
      pricesReviewedAt: '2026-12-14',
      pricesValidUntilMs: 0,
      prices: { source: 'live', atMs: 0, assets: { ETH: { usd: '3000', usdMicros: '3000000000', source: 'live' }, ...(usdtPrice ? { USDT: { usd: '1.05', usdMicros: '1050000', source: 'live' } } : {}) } },
    }) as unknown as MainnetDemo;
  const view = (d: MainnetDemo | null, known = true): DemoView => ({ demo: d, known });
  const ALL = [8453, 42161, 146];
  const everyRow = () => true;

  it('names the three USDT tokens Journear’s rule needs: Sonic’s, Base’s and Arbitrum’s', () => {
    expect(BRIDGE_USDT).toEqual([
      { chainId: 146, address: t('sonic:USDT').sodaxAddress },
      { chainId: 8453, address: t('base:USDT').sodaxAddress },
      { chainId: 42161, address: t('arbitrum:USDT').sodaxAddress },
    ]);
  });

  it('opens on the installed SDK (0.10.2): its token list has all three USDT rows', () => {
    for (const u of BRIDGE_USDT) expect(sdkListsUsdt(u.chainId, u.address)).toBe(true);
    expect(usdtBridgeOpen(view(demo(ALL)))).toBe(true);
    // Before 0.10.0 no row was listed: shut even with a demo that names every chain and prices USDT.
    expect(usdtBridgeOpen(view(demo(ALL)), () => false)).toBe(false);
    // The same list does have Arbitrum's USDC (a listed row reads), and it isn't USDT.
    expect(knownToken({ kind: 'evm', chainId: 42161 }, t('arbitrum:USDC').sodaxAddress)).toMatchObject({ symbol: 'USDC', decimals: 6 });
    expect(sdkListsUsdt(42161, t('arbitrum:USDC').sodaxAddress)).toBe(false);
  });

  it('opens once all three rows are listed, the demo names Base, Arbitrum and Sonic, and it prices USDT', () => {
    expect(usdtBridgeOpen(view(demo(ALL)), everyRow)).toBe(true);
    // Any one missing keeps it shut.
    expect(usdtBridgeOpen(view(demo(ALL)), (id) => id !== 42161)).toBe(false);
    expect(usdtBridgeOpen(view(demo(ALL)), (id) => id !== 146)).toBe(false);
    expect(usdtBridgeOpen(view(demo([8453, 146])), everyRow)).toBe(false);
    expect(usdtBridgeOpen(view(demo([8453, 42161])), everyRow)).toBe(false);
    expect(usdtBridgeOpen(view(demo(ALL, false)), everyRow)).toBe(false);
    expect(usdtBridgeOpen(view({ ...demo(ALL), prices: null } as MainnetDemo), everyRow)).toBe(false);
    expect(usdtBridgeOpen(view(null), everyRow)).toBe(false);
    expect(usdtBridgeOpen(view(null, false), everyRow)).toBe(false);
  });

  it('with what Journear tells each SDK version (@hana-id/core): open on 0.10.0 with Sonic on, shut otherwise', () => {
    const told = (sdk: string, sonic: boolean): DemoView => {
      const state = mainnetDemoState(sdk, sonic);
      const book = mainnetDemoPricesForSdk(fixedMainnetDemoPrices(), sdk);
      return view({ ...state, prices: { source: 'fixed', atMs: null, assets: book.assets } } as unknown as MainnetDemo);
    };
    const signs = (v: DemoView) => (['base', 'arbitrum', 'sonic'] as const).map((c) => demoAllows(v, c));
    expect([signs(told('0.10.0', true)), usdtBridgeOpen(told('0.10.0', true))]).toEqual([[true, true, true], true]);
    // Sonic not switched on yet: Arbitrum signs, Sonic and the USDT bridge don't.
    expect([signs(told('0.10.0', false)), usdtBridgeOpen(told('0.10.0', false))]).toEqual([[true, true, false], false]);
    expect([signs(told('0.8.0', true)), usdtBridgeOpen(told('0.8.0', true))]).toEqual([[true, false, false], false]);
  });

  it('asks the listing for each token by its chain and address', () => {
    const asked: [number, string][] = [];
    usdtBridgeOpen(view(demo(ALL)), (id, a) => (asked.push([id, a]), true));
    expect(asked).toEqual(BRIDGE_USDT.map((u) => [u.chainId, u.address]));
  });

  it('shut: the form never lists Base’s or Arbitrum’s USDT; open: it does, for the bridge only', () => {
    const gates = (open: boolean) => (open ? OPEN : []);
    for (const open of [false, true]) {
      expect(payTokens('base', 'arbitrum', PAGE_CHAINS, gates(open)).some((x) => x.id === 'base:USDT')).toBe(open);
      expect(payTokens('arbitrum', 'sonic', PAGE_CHAINS, gates(open)).some((x) => x.id === 'arbitrum:USDT')).toBe(open);
      expect(isOffered(t('sonic:USDT'), t('arbitrum:USDT'), PAGE_CHAINS, gates(open))).toBe(open);
      // Never towards Stellar, which has no USDT.
      expect(payTokens('base', 'stellar', PAGE_CHAINS, gates(open)).some((x) => x.id === 'base:USDT')).toBe(false);
    }
  });
});

describe('the form for a USDT bridge', () => {
  it('is a bridge with no Bridge/Swap switch (Journear never swaps Base’s or Arbitrum’s USDT)', () => {
    for (const [a, b] of [['base:USDT', 'arbitrum:USDT'], ['sonic:USDT', 'base:USDT'], ['arbitrum:USDT', 'sonic:USDT']] as const) {
      expect(hasFlowChoice(t(a), t(b))).toBe(false);
      expect(flowMode(t(a), t(b), null)).toBe('bridge');
      expect(flowMode(t(a), t(b), { pair: `${a}>${b}`, mode: 'swap' })).toBe('bridge');
    }
    // USDC keeps its switch, Arbitrum's included.
    expect(hasFlowChoice(t('arbitrum:USDC'), t('sonic:USDC'))).toBe(true);
    expect(flowMode(t('arbitrum:USDC'), t('sonic:USDC'), null)).toBe('bridge');
    expect(flowMode(t('arbitrum:USDC'), t('sonic:USDC'), { pair: 'arbitrum:USDC>sonic:USDC', mode: 'swap' })).toBe('swap');
    // Sonic's USDT to Base's USDC is a swap.
    expect(flowMode(t('sonic:USDT'), t('base:USDC'), null)).toBe('swap');
  });

  it('picking Base’s USDT to pay moves the receive side to USDT; picking ETH again keeps what ETH can buy', () => {
    const start = { from: t('base:ETH'), to: t('sonic:S') };
    const usdt = pickPay(start, t('base:USDT'), PAGE_CHAINS, OPEN);
    expect(usdt).toEqual({ from: t('base:USDT'), to: t('sonic:USDT') });
    expect(pickPay(usdt, t('base:ETH'), PAGE_CHAINS, OPEN)).toEqual({ from: t('base:ETH'), to: t('sonic:USDT') });
    expect(pickPay(start, t('base:USDC'), PAGE_CHAINS, OPEN)).toEqual({ from: t('base:USDC'), to: t('sonic:S') });
    // Shut, Base's USDT reaches nothing (the select doesn't list it).
    expect(() => pickPay(start, t('base:USDT'))).toThrow();
  });

  it('flipping a USDT bridge keeps it a USDT bridge', () => {
    const p = { from: t('base:USDT'), to: t('arbitrum:USDT') };
    expect(pickSource(p, 'arbitrum', PAGE_CHAINS, OPEN)).toEqual({ from: t('arbitrum:USDT'), to: t('base:USDT') });
  });
});

const EVM = '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3';
const ROUTER_WALLET = '0x1111111111111111111111111111111111111111';
const HUB_WALLET = '0x2222222222222222222222222222222222222222';
const AMOUNT = 5_000_000n;
const owner = { srcAddress: EVM, dstAddress: EVM };
const sodax = new Sodax();
const KEYS = { base: ChainKeys.BASE_MAINNET, arbitrum: ChainKeys.ARBITRUM_MAINNET, sonic: ChainKeys.SONIC_MAINNET } as const;
type Evm = keyof typeof KEYS;
const find = (chain: Evm, symbol: string) => sodax.config.findSupportedTokenBySymbol(KEYS[chain] as typeof ChainKeys.BASE_MAINNET, symbol)!;
const ERC20 = parseAbi(['function transfer(address to, uint256 amount)']);
const CALLS = parseAbiParameters('(address,uint256,bytes)[]');

/** What the SDK builds for this bridge, as the page's BuiltBridge. */
async function sdkBridge(symbol: 'USDC' | 'USDT', chain: Evm, dstChain: Evm): Promise<BuiltBridge> {
  const from = find(chain, symbol);
  const to = find(dstChain, symbol);
  const p = { srcChainKey: KEYS[chain], dstChainKey: KEYS[dstChain], srcAddress: EVM, srcToken: from.address, amount: AMOUNT, dstToken: to.address, recipient: EVM };
  const payload = sodax.bridge.buildBridgeData(p as never, from, to, undefined) as Hex;
  const hub = chain === 'sonic' ? ROUTER_WALLET : HUB_WALLET;
  const tx = await sodax.bridge.spoke.deposit({ srcChainKey: KEYS[chain], srcAddress: EVM, to: hub, token: from.address, amount: AMOUNT, data: payload, raw: true, skipSimulation: true } as never);
  if (!tx.ok) throw new Error(`the SDK did not build the ${chain} deposit`);
  return {
    builtAt: Date.now(),
    chain,
    dstChain,
    srcAddress: EVM,
    dstAddress: EVM,
    tx: tx.value as unknown as EvmRawTransaction,
    relayData: { address: hub, payload } as RelayExtraData,
    amountIn: AMOUNT,
    srcToken: t(`${chain}:${symbol}`).sodaxAddress,
    symbol,
    delivered: AMOUNT,
    ...(chain === 'sonic' ? { routerWallet: ROUTER_WALLET } : {}),
  };
}

describe('the hub-side addresses, held to the SDK’s packaged config', () => {
  it('Arbitrum’s USDC hub asset, the USDT vault and each USDT end’s hub asset', () => {
    expect(find('arbitrum', 'USDC')).toMatchObject({ address: t('arbitrum:USDC').sodaxAddress, hubAsset: USDC_HUB.arbitrum!.hubAsset, vault: SODA_USDC_VAULT, decimals: 6 });
    for (const c of ['base', 'arbitrum', 'sonic'] as const) {
      const x = find(c, 'USDT');
      expect(x.address.toLowerCase()).toBe(t(`${c}:USDT`).sodaxAddress.toLowerCase());
      expect(x.hubAsset.toLowerCase()).toBe(USDT_HUB[c]!.hubAsset.toLowerCase());
      expect(x.vault).toBe(SODA_USDT_VAULT);
      expect(x.decimals).toBe(USDT_HUB[c]!.decimals);
    }
    expect(USDT_HUB.sonic!.hubAsset).toBe(SONIC_USDT);
    expect(USDT_HUB.stellar).toBeUndefined();
  });
});

describe('the SDK’s own bridges pass the click’s check', () => {
  const cases = [
    ['USDC', 'arbitrum', 'sonic'],
    ['USDC', 'sonic', 'arbitrum'],
    ['USDC', 'arbitrum', 'base'],
    ['USDT', 'base', 'arbitrum'],
    ['USDT', 'arbitrum', 'base'],
    ['USDT', 'arbitrum', 'sonic'],
    ['USDT', 'sonic', 'base'],
    ['USDT', 'sonic', 'arbitrum'],
    ['USDT', 'base', 'sonic'],
  ] as const;
  const built: Record<string, BuiltBridge> = {};
  beforeAll(async () => {
    for (const [s, a, b] of cases) built[`${s} ${a}>${b}`] = await sdkBridge(s, a, b);
  });

  it.each(cases.map((c) => [`${c[0]} ${c[1]} → ${c[2]}`, c] as const))('%s', (_n, [s, a, b]) => {
    const x = built[`${s} ${a}>${b}`]!;
    expect(bridgeTemplate(s, a, b, encodeAddress(KEYS[b], EVM), AMOUNT)?.payload.toLowerCase()).toBe(x.relayData.payload.toLowerCase());
    expect(checkBridgeBuiltFor(x, owner)).toBeNull();
  });

  it('to Sonic, a USDT bridge pays out by transfer(user, amount) on Sonic’s USDT itself', () => {
    const [calls] = decodeAbiParameters(CALLS, built['USDT arbitrum>sonic']!.relayData.payload as Hex);
    const last = calls.at(-1)!;
    expect(last[0]).toBe(SONIC_USDT);
    expect(decodeFunctionData({ abi: ERC20, data: last[2] }).args).toEqual([encodeAddress(ChainKeys.SONIC_MAINNET, EVM), AMOUNT]);
  });

  it('refuses a USDT bridge read as USDC, and a USDC bridge read as USDT (each vault’s own calls)', () => {
    expect(checkBridgeBuiltFor({ ...built['USDT base>arbitrum']!, symbol: 'USDC' }, owner)).not.toBeNull();
    expect(checkBridgeBuiltFor({ ...built['USDC arbitrum>sonic']!, symbol: 'USDT' }, owner)).not.toBeNull();
    expect(checkBridgeBuiltFor({ ...built['USDT arbitrum>sonic']!, symbol: undefined }, owner)).not.toBeNull();
  });

  it('refuses a bridge to someone else, or from Sonic through someone else’s router wallet', () => {
    expect(checkBridgeBuiltFor(built['USDT base>arbitrum']!, { srcAddress: EVM, dstAddress: '0x000000000000000000000000000000000000dEaD' })).toMatch(/another wallet/);
    expect(checkBridgeBuiltFor({ ...built['USDC sonic>arbitrum']!, routerWallet: '0x3333333333333333333333333333333333333333' }, owner)).not.toBeNull();
  });

  it('has no template for a USDT bridge to or from Stellar, or for another symbol', () => {
    expect(bridgeTemplate('USDT', 'stellar', 'sonic', EVM, AMOUNT)).toBeNull();
    expect(bridgeTemplate('EURC', 'base', 'arbitrum', EVM, AMOUNT)).toBeNull();
    expect(bridgeTemplate('constructor', 'base', 'arbitrum', EVM, AMOUNT)).toBeNull();
  });
});
