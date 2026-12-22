// The click's owner check (checkBridgeBuiltFor) on USDC bridges to and from Sonic, with what @sodax/sdk 2.4.0 itself
// builds: the hub calls from `sodax.bridge.buildBridgeData` and the source transaction from its spoke `deposit` (raw;
// Base's with its simulation skipped). Built offline: fetch is blocked, so nothing reaches an RPC.
import { ChainKeys, encodeAddress, Sodax, SodaTokens, type EvmRawTransaction, type RelayExtraData } from '@sodax/sdk';
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { checkBridgeBuiltFor, type BuiltBridge } from '../src/sodax/bridge';
import { HUB_ASSET_MANAGER, SODA_USDC_VAULT, SONIC_USDC, SONIC_WALLET_ROUTER, sonicRouteMismatch, USDC_HUB, usdcBridgeTemplate } from '../src/sodax/owner';
import { tokenById } from '../src/sodax/tokens';

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

const EVM = '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3';
const OTHER = '0x000000000000000000000000000000000000dEaD';
/** The user's router wallet on Sonic (the SDK reads it from the router; any fixed address stands in here). */
const ROUTER_WALLET = '0x1111111111111111111111111111111111111111';
const AMOUNT = 5_000_000n;
const owner = { srcAddress: EVM, dstAddress: EVM };

const sodax = new Sodax();
const find = (chain: string, symbol: string) => sodax.config.findSupportedTokenBySymbol(chain as typeof ChainKeys.BASE_MAINNET, symbol)!;
const ROUTE = parseAbi(['function route((address addr, uint256 value, bytes data)[] calls)']);
const ERC20 = parseAbi(['function transfer(address to, uint256 amount)', 'function transferFrom(address from, address to, uint256 amount)']);
const CALLS = parseAbiParameters('(address,uint256,bytes)[]');
type Call = { addr: Hex; value: bigint; data: Hex };

function params(src: string, dst: string) {
  const from = find(src, 'USDC');
  const to = find(dst, 'USDC');
  return { from, to, p: { srcChainKey: src, dstChainKey: dst, srcAddress: EVM, srcToken: from.address, amount: AMOUNT, dstToken: to.address, recipient: EVM } };
}

function built(chain: 'base' | 'sonic' | 'stellar', dstChain: 'base' | 'sonic' | 'stellar', tx: EvmRawTransaction, payload: Hex, srcToken: string, hubWallet = ROUTER_WALLET): BuiltBridge {
  return {
    builtAt: Date.now(),
    chain,
    dstChain,
    srcAddress: EVM,
    dstAddress: EVM,
    tx,
    relayData: { address: hubWallet, payload } as RelayExtraData,
    amountIn: AMOUNT,
    srcToken,
    delivered: AMOUNT,
    ...(chain === 'sonic' ? { routerWallet: hubWallet } : {}),
  };
}

let fromSonic: BuiltBridge;
let toSonic: BuiltBridge;

beforeAll(async () => {
  // Sonic → Base.
  const a = params(ChainKeys.SONIC_MAINNET, ChainKeys.BASE_MAINNET);
  const payloadA = sodax.bridge.buildBridgeData(a.p as never, a.from, a.to, undefined) as Hex;
  const txA = await sodax.bridge.spoke.deposit({ srcChainKey: ChainKeys.SONIC_MAINNET, srcAddress: EVM, to: ROUTER_WALLET, token: a.from.address, amount: AMOUNT, data: payloadA, raw: true } as never);
  if (!txA.ok) throw new Error('the SDK did not build the Sonic deposit');
  fromSonic = built('sonic', 'base', txA.value as unknown as EvmRawTransaction, payloadA, a.from.address);
  // Base → Sonic.
  const b = params(ChainKeys.BASE_MAINNET, ChainKeys.SONIC_MAINNET);
  const payloadB = sodax.bridge.buildBridgeData(b.p as never, b.from, b.to, undefined) as Hex;
  const txB = await sodax.bridge.spoke.deposit({ srcChainKey: ChainKeys.BASE_MAINNET, srcAddress: EVM, to: '0x2222222222222222222222222222222222222222', token: b.from.address, amount: AMOUNT, data: payloadB, raw: true, skipSimulation: true } as never);
  if (!txB.ok) throw new Error('the SDK did not build the Base deposit');
  toSonic = built('base', 'sonic', txB.value as unknown as EvmRawTransaction, payloadB, b.from.address, '0x2222222222222222222222222222222222222222');
});

const routeCalls = (b: BuiltBridge): Call[] => [...decodeFunctionData({ abi: ROUTE, data: b.tx.data as Hex }).args[0]] as Call[];
const withRoute = (b: BuiltBridge, calls: Call[], extra: Partial<EvmRawTransaction> = {}): BuiltBridge => ({
  ...b,
  tx: { ...(b.tx as EvmRawTransaction), data: encodeFunctionData({ abi: ROUTE, functionName: 'route', args: [calls] }), ...extra },
});
const pull = (from: string, to: string, amount: bigint): Hex => encodeFunctionData({ abi: ERC20, functionName: 'transferFrom', args: [from as Hex, to as Hex, amount] });

describe('the SDK’s own Sonic bridges pass the click’s check', () => {
  it('pins the router and Sonic’s USDC to the SDK’s config', () => {
    expect(sodax.config.getChainConfig(ChainKeys.SONIC_MAINNET).addresses.walletRouter).toBe(SONIC_WALLET_ROUTER);
    expect(tokenById('sonic:USDC').contract).toBe(SONIC_USDC);
  });

  it('from Sonic: route on the router, transferFrom into the router wallet, then the payload’s calls', () => {
    expect(fromSonic.tx.to).toBe(SONIC_WALLET_ROUTER);
    const calls = routeCalls(fromSonic);
    expect(calls).toHaveLength(5);
    expect(decodeFunctionData({ abi: ERC20, data: calls[0]!.data }).args).toEqual([EVM, ROUTER_WALLET, AMOUNT]);
    expect(checkBridgeBuiltFor(fromSonic, owner)).toBeNull();
  });

  it('to Sonic: the last hub call is transfer(user, amount) on Sonic’s USDC', () => {
    const [calls] = decodeAbiParameters(CALLS, toSonic.relayData.payload as Hex);
    const last = calls.at(-1)!;
    expect(last[0]).toBe(SONIC_USDC);
    expect(decodeFunctionData({ abi: ERC20, data: last[2] }).args).toEqual([encodeAddress(ChainKeys.SONIC_MAINNET, EVM), AMOUNT]);
    expect(checkBridgeBuiltFor(toSonic, owner)).toBeNull();
  });

  it('to Sonic from Stellar: the same last call, read from the payload the Soroban transaction carries', () => {
    const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
    const from = find(ChainKeys.STELLAR_MAINNET, 'USDC');
    const to = find(ChainKeys.SONIC_MAINNET, 'USDC');
    // 5,000,000 stroops is 0.5 USDC: 500,000 on Sonic.
    const p = { srcChainKey: ChainKeys.STELLAR_MAINNET, dstChainKey: ChainKeys.SONIC_MAINNET, srcAddress: G, srcToken: from.address, amount: AMOUNT, dstToken: to.address, recipient: EVM };
    const payload = sodax.bridge.buildBridgeData(p as never, from, to, undefined) as Hex;
    const stellarTx = Buffer.concat([Buffer.from('xdr-before'), Buffer.from(payload.slice(2), 'hex'), Buffer.from('after')]).toString('base64');
    const b: BuiltBridge = { ...toSonic, chain: 'stellar', srcAddress: G, delivered: 500_000n, relayData: { ...toSonic.relayData, payload }, tx: { from: G, data: stellarTx } as unknown as BuiltBridge['tx'] };
    expect(checkBridgeBuiltFor(b, { srcAddress: G, dstAddress: EVM })).toBeNull();
  });
});

describe('a tampered bridge from Sonic is refused', () => {
  const refused = (b: BuiltBridge) => expect(checkBridgeBuiltFor(b, owner)).not.toBeNull();

  it('sent somewhere other than the router, or carrying S', () => {
    refused({ ...fromSonic, tx: { ...(fromSonic.tx as EvmRawTransaction), to: OTHER } });
    refused({ ...fromSonic, tx: { ...(fromSonic.tx as EvmRawTransaction), value: 1n } });
  });

  it('a first call on another token, with S, or not a transferFrom', () => {
    const calls = routeCalls(fromSonic);
    refused(withRoute(fromSonic, [{ ...calls[0]!, addr: tokenById('sonic:USDT').contract! }, ...calls.slice(1)]));
    refused(withRoute(fromSonic, [{ ...calls[0]!, value: 1n }, ...calls.slice(1)]));
    refused(withRoute(fromSonic, [{ ...calls[0]!, data: encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [ROUTER_WALLET, AMOUNT] }) }, ...calls.slice(1)]));
  });

  it('pulling from another wallet, into another wallet, or another amount', () => {
    const calls = routeCalls(fromSonic);
    expect(checkBridgeBuiltFor(withRoute(fromSonic, [{ ...calls[0]!, data: pull(OTHER, ROUTER_WALLET, AMOUNT) }, ...calls.slice(1)]), owner)).toMatch(/another wallet/);
    refused(withRoute(fromSonic, [{ ...calls[0]!, data: pull(EVM, OTHER, AMOUNT) }, ...calls.slice(1)]));
    refused(withRoute(fromSonic, [{ ...calls[0]!, data: pull(EVM, ROUTER_WALLET, AMOUNT + 1n) }, ...calls.slice(1)]));
  });

  it('hub calls that differ from the payload checked: changed, dropped, added or reordered', () => {
    const calls = routeCalls(fromSonic);
    const last = calls.at(-1)!;
    refused(withRoute(fromSonic, [...calls.slice(0, -1), { ...last, data: `${last.data.slice(0, -2)}ff` as Hex }]));
    refused(withRoute(fromSonic, [...calls.slice(0, -1), { ...last, value: 1n }]));
    refused(withRoute(fromSonic, calls.slice(0, -1)));
    refused(withRoute(fromSonic, [...calls, last]));
    refused(withRoute(fromSonic, [calls[0]!, calls[2]!, calls[1]!, ...calls.slice(3)]));
  });

  it('trailing bytes after route’s arguments', () => {
    refused({ ...fromSonic, tx: { ...(fromSonic.tx as EvmRawTransaction), data: `${fromSonic.tx.data}00` as Hex } });
  });

  it('a payload that pays another wallet (route and payload changed together)', () => {
    const b = params(ChainKeys.SONIC_MAINNET, ChainKeys.BASE_MAINNET);
    const payload = sodax.bridge.buildBridgeData({ ...b.p, recipient: OTHER } as never, b.from, b.to, undefined) as Hex;
    const [hub] = decodeAbiParameters(CALLS, payload);
    const calls = [routeCalls(fromSonic)[0]!, ...hub.map(([addr, value, data]) => ({ addr, value, data }))];
    expect(checkBridgeBuiltFor(withRoute({ ...fromSonic, relayData: { ...fromSonic.relayData, payload } }, calls), owner)).toMatch(/another wallet/);
  });

  it('a payload or router wallet the transaction doesn’t carry', () => {
    expect(sonicRouteMismatch({ txFrom: EVM, txData: fromSonic.tx.data, payload: toSonic.relayData.payload, chain: 'sonic', txTo: SONIC_WALLET_ROUTER, txValue: 0n, hubWallet: ROUTER_WALLET, srcToken: fromSonic.srcToken, amount: AMOUNT }, EVM)).not.toBeNull();
    refused({ ...fromSonic, relayData: { ...fromSonic.relayData, address: OTHER } });
  });
});

describe('a tampered bridge to Sonic is refused', () => {
  const withLast = (call: [Hex, bigint, Hex]): BuiltBridge => {
    const [calls] = decodeAbiParameters(CALLS, toSonic.relayData.payload as Hex);
    const payload = encodeAbiParameters(CALLS, [[...calls.slice(0, -1), call]]);
    // The transaction carries the tampered payload too, so only the last call's reading can catch it.
    return { ...toSonic, relayData: { ...toSonic.relayData, payload }, tx: { ...(toSonic.tx as EvmRawTransaction), data: `0x00${payload.slice(2)}` as Hex } };
  };
  const transfer = (to: string, amount = AMOUNT): Hex => encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [to as Hex, amount] });

  it('paying another wallet', () => {
    expect(checkBridgeBuiltFor(withLast([SONIC_USDC, 0n, transfer(OTHER)]), owner)).toMatch(/another wallet/);
  });

  it('a last call on another token, carrying S, or not a transfer', () => {
    for (const b of [
      withLast([tokenById('sonic:USDT').contract!, 0n, transfer(EVM)]),
      withLast([SONIC_USDC, 1n, transfer(EVM)]),
      withLast([SONIC_USDC, 0n, pull(EVM, EVM, AMOUNT)]),
    ])
      expect(checkBridgeBuiltFor(b, owner)).toMatch(/couldn’t be read/);
  });

  it('a transaction that doesn’t carry the payload checked', () => {
    expect(checkBridgeBuiltFor({ ...toSonic, tx: { ...(toSonic.tx as EvmRawTransaction), data: '0xdeadbeef' } }, owner)).toMatch(/doesn’t carry/);
  });
});

describe('the hub-call template, pinned to the SDK', () => {
  it('holds the vault, the hub asset manager and each network’s USDC hub asset equal to @sodax/sdk 2.4.0', () => {
    expect(SODA_USDC_VAULT).toBe((SodaTokens as unknown as Record<string, { address: string }>).sodaUSDC!.address);
    expect(HUB_ASSET_MANAGER).toBe(sodax.bridge.hubProvider.chainConfig.addresses.assetManager);
    const keys = { base: ChainKeys.BASE_MAINNET, stellar: ChainKeys.STELLAR_MAINNET, sonic: ChainKeys.SONIC_MAINNET };
    for (const [chain, key] of Object.entries(keys)) {
      const t = find(key, 'USDC') as unknown as { hubAsset: string; vault: string; decimals: number };
      expect(USDC_HUB[chain]).toEqual({ hubAsset: t.hubAsset, decimals: t.decimals });
      expect(t.vault).toBe(SODA_USDC_VAULT);
    }
  });

  it('is byte for byte what buildBridgeData makes, for every pair of the page’s networks', () => {
    const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
    const keys = { base: ChainKeys.BASE_MAINNET, stellar: ChainKeys.STELLAR_MAINNET, sonic: ChainKeys.SONIC_MAINNET } as const;
    for (const src of ['base', 'stellar', 'sonic'] as const)
      for (const dst of ['base', 'stellar', 'sonic'] as const) {
        if (src === dst) continue;
        const from = find(keys[src], 'USDC');
        const to = find(keys[dst], 'USDC');
        const recipient = dst === 'stellar' ? G : EVM;
        const p = { srcChainKey: keys[src], dstChainKey: keys[dst], srcAddress: src === 'stellar' ? G : EVM, srcToken: from.address, amount: 1_234_567n, dstToken: to.address, recipient };
        const sdk = sodax.bridge.buildBridgeData(p as never, from, to, undefined);
        const mine = usdcBridgeTemplate(src, dst, encodeAddress(keys[dst], recipient), 1_234_567n);
        expect(mine?.payload.toLowerCase(), `${src} → ${dst}`).toBe(sdk.toLowerCase());
      }
    expect(usdcBridgeTemplate('sonic', 'solana', EVM, 1n)).toBeNull();
    expect(usdcBridgeTemplate('sonic', 'sonic', EVM, 1n)).toBeNull();
  });
});

describe('Sonic bridges whose hub calls differ from the template are refused', () => {
  const VAULT_ABI = parseAbi(['function deposit(address token, uint256 amount)', 'function withdraw(address token, uint256 amount)']);
  const HUB_PAY = parseAbi(['function transfer(address token, bytes to, uint256 amount, bytes data)']);
  const OTHER_VAULT = '0x9999999999999999999999999999999999999999';
  const hub = (b: BuiltBridge): Call[] => decodeAbiParameters(CALLS, b.relayData.payload as Hex)[0].map(([addr, value, data]) => ({ addr, value, data }));
  /** The bridge with these hub calls, carried consistently: in the route from Sonic, inside the deposit from Base. */
  const withHub = (b: BuiltBridge, calls: Call[]): BuiltBridge => {
    const payload = encodeAbiParameters(CALLS, [calls.map((c) => [c.addr, c.value, c.data] as const)]);
    const next = { ...b, relayData: { ...b.relayData, payload } };
    return b.chain === 'sonic' ? withRoute(next, [routeCalls(b)[0]!, ...calls]) : { ...next, tx: { ...(b.tx as EvmRawTransaction), data: `0x00${payload.slice(2)}` as Hex } };
  };
  const hubCallsRefused = (b: BuiltBridge) => expect(checkBridgeBuiltFor(b, owner)).toMatch(/hub calls aren’t the ones/);

  for (const which of ['from Sonic', 'to Sonic'] as const) {
    const pick = () => (which === 'from Sonic' ? fromSonic : toSonic);

    it(`${which}: the SDK's own calls pass, and an extra middle call is refused`, () => {
      const b = pick();
      expect(checkBridgeBuiltFor(withHub(b, hub(b)), owner)).toBeNull();
      const calls = hub(b);
      hubCallsRefused(withHub(b, [...calls.slice(0, 2), { addr: SODA_USDC_VAULT, value: 0n, data: encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [OTHER, 1n] }) }, ...calls.slice(2)]));
    });

    it(`${which}: a wrong withdrawal amount, a wrong delivered amount, a wrong vault`, () => {
      const b = pick();
      const calls = hub(b);
      const w = decodeFunctionData({ abi: VAULT_ABI, data: calls[2]!.data }).args as readonly [Hex, bigint];
      hubCallsRefused(withHub(b, [calls[0]!, calls[1]!, { ...calls[2]!, data: encodeFunctionData({ abi: VAULT_ABI, functionName: 'withdraw', args: [w[0], w[1] - 1n] }) }, calls[3]!]));
      hubCallsRefused({ ...b, delivered: b.delivered + 1n });
      const payout = which === 'to Sonic'
        ? encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [EVM, AMOUNT - 1n] })
        : encodeFunctionData({ abi: HUB_PAY, functionName: 'transfer', args: [USDC_HUB.base!.hubAsset as Hex, encodeAddress(ChainKeys.BASE_MAINNET, EVM) as Hex, AMOUNT - 1n, '0x'] });
      hubCallsRefused(withHub(b, [...calls.slice(0, 3), { ...calls[3]!, data: payout }]));
      hubCallsRefused(withHub(b, calls.map((c) => (same(c.addr, SODA_USDC_VAULT) ? { ...c, addr: OTHER_VAULT } : c))));
    });
  }

  it('from Sonic: a router wallet other than the one the page read, even when the build and the route agree on it', () => {
    const calls = routeCalls(fromSonic);
    const moved = withRoute({ ...fromSonic, relayData: { ...fromSonic.relayData, address: OTHER } }, [{ ...calls[0]!, data: pull(EVM, OTHER, AMOUNT) }, ...calls.slice(1)]);
    expect(moved.routerWallet).toBe(ROUTER_WALLET);
    expect(checkBridgeBuiltFor(moved, owner)).not.toBeNull();
    expect(checkBridgeBuiltFor({ ...fromSonic, routerWallet: undefined }, owner)).not.toBeNull();
  });
});

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
