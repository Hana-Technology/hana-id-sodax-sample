// The click's owner check (checkBridgeBuiltFor) on USDC bridges to and from Sonic, with what @sodax/sdk 2.4.0 itself
// builds: the hub calls from `sodax.bridge.buildBridgeData` and the source transaction from its spoke `deposit` (raw;
// Base's with its simulation skipped). Built offline: fetch is blocked, so nothing reaches an RPC.
import { ChainKeys, encodeAddress, Sodax, type EvmRawTransaction, type RelayExtraData } from '@sodax/sdk';
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { checkBridgeBuiltFor, type BuiltBridge } from '../src/sodax/bridge';
import { SONIC_USDC, SONIC_WALLET_ROUTER, sonicRouteMismatch } from '../src/swap/owner';
import { tokenById } from '../src/tokens';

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
    const stellarTx = Buffer.concat([Buffer.from('xdr-before'), Buffer.from(toSonic.relayData.payload.slice(2), 'hex'), Buffer.from('after')]).toString('base64');
    const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
    const b: BuiltBridge = { ...toSonic, chain: 'stellar', srcAddress: G, tx: { from: G, data: stellarTx } as unknown as BuiltBridge['tx'] };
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
