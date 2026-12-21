// Sonic (146) in the swap and bridge forms (S6 piece B4), against a fake Sodax and a fake wallet provider: nothing here
// reaches an RPC, Sodax's API or Journear.
import { ChainKeys, encodeAddress, type EvmRawTransaction, type IEvmWalletProvider } from '@sodax/sdk';
import type { MainnetDemo } from '@hana-id/web';
import { encodeFunctionData, parseAbi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountUrl, EXPLORER_NAMES, txUrl } from '../src/balances/links';
import { readEvmBalances, type EvmReader } from '../src/balances/base';
import { addressOn, amountOf } from '../src/balances/useBalances';
import { totalUsd } from '../src/balances/BalancesPanel';
import { buildBridge, bridgeParams, checkBridgeApproval, submitBridge, type BridgeArgs, type BuiltBridge } from '../src/sodax/bridge';
import { resetSodaxCooldown } from '../src/sodax/cooldown';
import {
  approvalFrom,
  buildSwap,
  checkApproval,
  checkBuiltFor,
  DEADLINE_SECONDS,
  deliveryTx,
  evmWallet,
  sendApproval,
  sendSwap,
  submitToSodax,
  swapParams,
  type BuiltSwap,
  type SwapArgs,
  type SwapWallets,
} from '../src/sodax/swap';
import { approvalText } from '../src/swap/approval';
import { handOffLine } from '../src/swap/HandOff';
import type { Tracking } from '../src/swap/tracker';
import { GAS_RESERVE, hanaPricing } from '../src/swap/limits';
import { tokenById, tokensOn } from '../src/tokens';
import { demoAllows, sendStepLine } from '../src/hana/mainnetDemo';

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

const h = vi.hoisted(() => ({ sodax: {} as Record<string, any>, relay: vi.fn() }));
vi.mock('../src/sodax/sodax', () => ({ getSodax: async () => h.sodax }));
vi.mock('@sodax/sdk', async (orig) => ({ ...(await orig<typeof import('@sodax/sdk')>()), relayTxAndWaitPacket: h.relay }));

const EVM = '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3';
const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const t = tokenById;
const tx = (data: string): EvmRawTransaction => ({ from: EVM, to: '0x29219dd400f2Bf60E5a23d13Be72B486D4038894', value: 0n, data: data as `0x${string}` });
const INTENTS = '0x6382D6ccD780758C5e8A6123c33ee8F4472F96ef';
const ASSET_MANAGER = '0x7777777777777777777777777777777777777777';
const ROUTER_WALLET = '0x1111111111111111111111111111111111111111';
const APPROVE = parseAbi(['function approve(address spender, uint256 amount)']);
const approveTx = (token: string, spender: string, amount: bigint): EvmRawTransaction => ({
  from: EVM,
  to: token as `0x${string}`,
  value: 0n,
  data: encodeFunctionData({ abi: APPROVE, functionName: 'approve', args: [spender as `0x${string}`, amount] }),
});
const USDT = '0x6047828dc181963ba44974801FF68e538dA5eaF9';
const APPROVE_USDT = approveTx(USDT, INTENTS, 5_000_000n);
const RESET_USDT = approveTx(USDT, INTENTS, 0n);
const APPROVE_ROUTER = approveTx('0x29219dd400f2Bf60E5a23d13Be72B486D4038894', ROUTER_WALLET, 5_000_000n);
const intentTx = { from: EVM, to: '0x6382D6ccD780758C5e8A6123c33ee8F4472F96ef', value: 0n, data: '0xintent' } as EvmRawTransaction;

const swapArgs = (from: string, to: string, amountIn = 5_000_000n): SwapArgs => {
  const pair = { from: t(from), to: t(to) };
  return { pair, srcAddress: from.startsWith('stellar') ? G : EVM, dstAddress: to.startsWith('stellar') ? G : EVM, amountIn, quoted: 4_000_000n };
};

function fakeSodax() {
  const lookup = (chain: string, symbol: string) => {
    const demo = [...tokensOn('base'), ...tokensOn('stellar'), ...tokensOn('sonic')].find((x) => x.symbol === symbol && ChainKeyOf[x.chain] === chain);
    return demo && { chainKey: chain, address: demo.sodaxAddress, symbol, decimals: demo.decimals };
  };
  return {
    config: {
      findSupportedTokenBySymbol: vi.fn(lookup),
      relay: { relayerApiEndpoint: 'https://relayer.example' },
      solver: { intentsContract: INTENTS },
      getChainConfig: vi.fn(() => ({ addresses: { assetManager: ASSET_MANAGER } })),
    },
    swaps: {
      isAllowanceValid: vi.fn(async () => ({ ok: true, value: false })),
      buildApproveTxs: vi.fn(async () => ({ ok: true, value: { approveTx: APPROVE_USDT } as { approveTx: unknown; resetTx?: unknown } })),
      approve: vi.fn(),
      createIntent: vi.fn(async (call: { params: { srcAddress: string; dstAddress: string; srcChainKey: string; dstChainKey: string } }) => ({
        ok: true,
        value: {
          tx: intentTx,
          intent: { srcAddress: encodeAddress(call.params.srcChainKey as never, call.params.srcAddress), dstAddress: encodeAddress(call.params.dstChainKey as never, call.params.dstAddress) },
          relayData: { address: '0xhub', payload: '0x' },
        },
      })),
      getIntentHash: vi.fn(() => '0xhash'),
      getSolvedIntentPacket: vi.fn(async () => ({ ok: true, value: { dst_tx_hash: '0xpacket' } })),
    },
    bridge: {
      isBridgeable: vi.fn(() => true),
      hubProvider: { getUserHubWalletAddress: vi.fn(async () => ROUTER_WALLET) },
      getBridgeableAmount: vi.fn(async () => ({ ok: true, value: { amount: 1_000_000_000n, decimals: 6, type: 'DEPOSIT_LIMIT' } })),
      isAllowanceValid: vi.fn(async () => ({ ok: true, value: false })),
      buildApproveTxs: vi.fn(async () => ({ ok: true, value: { approveTx: APPROVE_ROUTER } as { approveTx: unknown; resetTx?: unknown } })),
      approve: vi.fn(),
      createBridgeIntent: vi.fn(async () => ({ ok: true, value: { tx: { from: EVM, to: '0xC67C', value: 0n, data: '0xroute' }, relayData: { address: '0xhub', payload: '0x' } } })),
    },
  };
}
const ChainKeyOf: Record<string, string> = { base: ChainKeys.BASE_MAINNET, stellar: ChainKeys.STELLAR_MAINNET, sonic: ChainKeys.SONIC_MAINNET };

function fakeWallet(receipts: string[] = []): IEvmWalletProvider & { sent: EvmRawTransaction[] } {
  const sent: EvmRawTransaction[] = [];
  let n = 0;
  return {
    sent,
    sendTransaction: vi.fn(async (raw: EvmRawTransaction) => {
      sent.push(raw);
      return `0x${(++n).toString(16).padStart(64, '0')}` as `0x${string}`;
    }),
    waitForTransactionReceipt: vi.fn(async () => ({ status: receipts.shift() ?? 'success' })),
  } as unknown as IEvmWalletProvider & { sent: EvmRawTransaction[] };
}

let sodax: ReturnType<typeof fakeSodax>;
beforeEach(() => {
  resetSodaxCooldown();
  vi.clearAllMocks();
  sodax = fakeSodax();
  h.sodax = sodax;
});

describe('the approval before a swap from Sonic', () => {
  it('asks for nothing when the allowance is already valid', async () => {
    sodax.swaps.isAllowanceValid.mockResolvedValue({ ok: true, value: true });
    await expect(checkApproval(swapArgs('sonic:USDC', 'base:USDC'))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.swaps.isAllowanceValid).toHaveBeenCalledWith({ params: expect.objectContaining({ srcChainKey: ChainKeys.SONIC_MAINNET, inputAmount: 5_000_000n }), raw: true });
    expect(sodax.swaps.buildApproveTxs).not.toHaveBeenCalled();
  });

  it('when it is not valid: approve, wait for it, then create the intent', async () => {
    const a = swapArgs('sonic:USDT', 'stellar:USDC');
    const approval = await checkApproval(a);
    expect(approval).toEqual({ ok: true, needed: true, tx: APPROVE_USDT });
    expect(sodax.swaps.buildApproveTxs).toHaveBeenCalledWith({ params: expect.objectContaining({ srcChainKey: ChainKeys.SONIC_MAINNET, dstChainKey: ChainKeys.STELLAR_MAINNET, inputToken: t('sonic:USDT').sodaxAddress }), raw: true });
    const wallet = fakeWallet();
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    await expect(sendApproval(approval, wallet)).resolves.toEqual({ hash: expect.any(String), ok: true });
    expect(wallet.sent).toEqual([APPROVE_USDT]);
    expect(wallet.waitForTransactionReceipt).toHaveBeenCalledTimes(1);
    // The page builds again once the approval has landed (SodaxPage's effect on approve.state), and sends that.
    const built = await buildSwap(a);
    expect(built.ok).toBe(true);
    expect(sodax.swaps.createIntent).toHaveBeenCalledTimes(1);
    if (!built.ok) return;
    await sendSwap(built.swap, { base: fakeWallet(), sonic: wallet, arbitrum: fakeWallet(), stellar: {} as SwapWallets['stellar'] });
    expect(wallet.sent.map((x) => x.data)).toEqual([APPROVE_USDT.data, '0xintent']);
  });

  it('the reset: sets a stale allowance to 0 first, mined before the approve is sent', async () => {
    sodax.swaps.buildApproveTxs.mockResolvedValue({ ok: true, value: { resetTx: RESET_USDT, approveTx: APPROVE_USDT } });
    const approval = await checkApproval(swapArgs('sonic:USDT', 'base:USDC'));
    expect(approval).toEqual({ ok: true, needed: true, tx: APPROVE_USDT, resetTx: RESET_USDT });
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    const wallet = fakeWallet();
    const r = await sendApproval(approval, wallet);
    expect(wallet.sent).toEqual([RESET_USDT, APPROVE_USDT]);
    expect(r).toMatchObject({ ok: true, resetHash: expect.any(String) });
    expect(approvalText(t('sonic:USDT'), 'swap', true)).toBe(
      'An ERC-20 on Sonic needs an allowance for Sodax’s Intents contract on Sonic first: two more Journear approvals: first your old USDT allowance is set to 0, then the new one, then the swap.',
    );
  });

  it('the reset: a reset that fails on chain stops there, and the approve is never sent', async () => {
    const wallet = fakeWallet(['reverted']);
    const r = await sendApproval({ resetTx: tx('0xreset'), tx: tx('0xapprove') }, wallet);
    expect(r.ok).toBe(false);
    expect(wallet.sent.map((x) => x.data)).toEqual(['0xreset']);
  });

  it('refuses an answer that isn’t an unsigned transaction', () => {
    expect(approvalFrom({ approveTx: '0xhash' })).toMatchObject({ ok: false });
    expect(approvalFrom({ approveTx: tx('0xa'), resetTx: 7 })).toMatchObject({ ok: false });
  });

  it('S, Sonic’s gas token, needs no approval (and Sodax isn’t asked)', async () => {
    await expect(checkApproval(swapArgs('sonic:S', 'base:ETH', 10n ** 18n))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.swaps.isAllowanceValid).not.toHaveBeenCalled();
    expect(sodax.swaps.buildApproveTxs).not.toHaveBeenCalled();
  });

  it('words the approval by chain and flow', () => {
    expect(approvalText(t('base:USDC'), 'swap', false)).toBe('An ERC-20 on Base needs an allowance for Sodax’s asset manager on Base first: one more Journear approval, then the swap.');
    expect(approvalText(t('sonic:USDC'), 'bridge', false)).toBe('An ERC-20 on Sonic needs an allowance for your own Sodax router wallet on Sonic first: one more Journear approval, then the bridge.');
  });
});

describe('a swap to Sonic from Base', () => {
  it('builds the intent with Sonic as the destination, paying the user’s own EVM address there', async () => {
    const a = swapArgs('base:ETH', 'sonic:S', 10n ** 15n);
    const built = await buildSwap(a);
    expect(built).toMatchObject({ ok: true, swap: { chain: 'base', dstChain: 'sonic', srcAddress: EVM, dstAddress: EVM } });
    expect(sodax.swaps.createIntent.mock.calls[0]![0]).toEqual({
      params: expect.objectContaining({ srcChainKey: ChainKeys.BASE_MAINNET, dstChainKey: ChainKeys.SONIC_MAINNET, inputToken: '0x0000000000000000000000000000000000000000', outputToken: '0x0000000000000000000000000000000000000000', dstAddress: EVM }),
      raw: true,
    });
    if (!built.ok) return;
    expect(checkBuiltFor(built.swap, { srcAddress: EVM, dstAddress: EVM })).toBeNull();
    expect(checkBuiltFor(built.swap, { srcAddress: EVM, dstAddress: '0x000000000000000000000000000000000000dEaD' })).toMatch(/another wallet/);
  });

  it('sends it with the Base provider; ETH needs no approval', async () => {
    await expect(checkApproval(swapArgs('base:ETH', 'sonic:USDC'))).resolves.toEqual({ ok: true, needed: false });
    const base = fakeWallet();
    const sonic = fakeWallet();
    await sendSwap({ chain: 'base', tx: intentTx }, { base, sonic, arbitrum: fakeWallet(), stellar: {} as SwapWallets['stellar'] });
    expect(base.sent).toHaveLength(1);
    expect(sonic.sent).toHaveLength(0);
  });

  it('reads the delivery on Sonic as the solver’s fill itself (no packet to wait for)', async () => {
    await expect(deliveryTx('sonic', '0xfill')).resolves.toBe('0xfill');
    expect(sodax.swaps.getSolvedIntentPacket).not.toHaveBeenCalled();
    await expect(deliveryTx('base', '0xfill')).resolves.toBe('0xpacket');
  });

  it('a Sonic ERC-20 bought from Stellar needs nothing on Sonic: the approval is the source’s', async () => {
    await expect(checkApproval(swapArgs('stellar:XLM', 'sonic:WETH'))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.swaps.isAllowanceValid).not.toHaveBeenCalled();
  });
});

describe('no partner fee, a 10-minute deadline, an unpadded gas limit', () => {
  it('passes no partner fee and no extras, and a deadline 10 minutes out', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 21, 12, 0, 0) });
    try {
      const built = await buildSwap(swapArgs('sonic:USDC', 'base:USDC'));
      const call = sodax.swaps.createIntent.mock.calls[0]![0] as Record<string, unknown> & { params: Record<string, unknown> };
      expect(Object.keys(call).sort()).toEqual(['params', 'raw']);
      expect(call.params).not.toHaveProperty('partnerFee');
      expect(DEADLINE_SECONDS).toBe(600);
      const expected = BigInt(Date.UTC(2026, 11, 21, 12, 10, 0) / 1000);
      expect(call.params.deadline).toBe(expected);
      expect(built).toMatchObject({ ok: true, swap: { deadline: expected } });
      expect(swapParams(swapArgs('sonic:USDC', 'base:USDC'), 1n)).toMatchObject({ deadline: 1n, allowPartialFill: false, data: '0x' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends Sodax’s transaction on Sonic exactly as built, with no gas limit added', async () => {
    const sonic = fakeWallet();
    await sendSwap({ chain: 'sonic', tx: intentTx }, { base: fakeWallet(), sonic, arbitrum: fakeWallet(), stellar: {} as SwapWallets['stellar'] });
    expect(sonic.sent).toEqual([intentTx]);
    expect(sonic.sent[0]).not.toHaveProperty('gas');
    expect(sonic.sent[0]).not.toHaveProperty('gasLimit');
    expect(() => evmWallet('stellar', { base: fakeWallet(), arbitrum: fakeWallet(), sonic })).toThrow();
  });
});

describe('the explorer link and the address on Sonic', () => {
  it('links to SonicScan', () => {
    expect(txUrl('sonic', '0xabc')).toBe('https://sonicscan.org/tx/0xabc');
    expect(accountUrl('sonic', EVM)).toBe(`https://sonicscan.org/address/${EVM}`);
    expect(EXPLORER_NAMES.sonic).toBe('SonicScan');
  });

  it('uses the user’s EVM address on Sonic, as on Base', () => {
    expect(addressOn('sonic', { evm: EVM, stellar: G })).toBe(EVM);
    expect(addressOn('stellar', { evm: EVM, stellar: G })).toBe(G);
    expect(() => addressOn('solana', { evm: EVM, stellar: G })).toThrow();
  });
});

describe('balances on Sonic', () => {
  it('reads S as the coin and each ERC-20 by balanceOf, for the user’s EVM address', async () => {
    const balances: Record<string, bigint> = {
      '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38': 2n * 10n ** 18n,
      '0x29219dd400f2Bf60E5a23d13Be72B486D4038894': 3_000_000n,
      '0x6047828dc181963ba44974801FF68e538dA5eaF9': 0n,
      '0x50c42dEAcD8Fc9773493ED674b675bE577f2634b': 10n ** 15n,
    };
    const reader = {
      getBalance: vi.fn(async ({ address }: { address: string }) => (address === EVM ? 5n * 10n ** 18n : 0n)),
      readContract: vi.fn(async ({ address, functionName, args }: { address: string; functionName: string; args: string[] }) => {
        expect(functionName).toBe('balanceOf');
        expect(args).toEqual([EVM]);
        return balances[address]!;
      }),
    } as unknown as EvmReader;
    const read = await readEvmBalances('sonic', EVM, tokensOn('sonic'), reader);
    expect([...read.amounts]).toEqual([
      ['sonic:S', 5n * 10n ** 18n],
      ['sonic:wS', 2n * 10n ** 18n],
      ['sonic:USDC', 3_000_000n],
      ['sonic:USDT', 0n],
      ['sonic:WETH', 10n ** 15n],
    ]);
    expect(amountOf({ sonic: read }, 'sonic:USDC')).toBe(3_000_000n);
    expect(amountOf({ base: { amounts: new Map([['base:USDC', 1n]]) } }, 'sonic:USDC')).toBeUndefined();
  });

  it('counts Sonic in the total only once every chain is in, at Sodax’s prices by price symbol', () => {
    const ok = <T,>(value: T) => ({ status: 'ok' as const, value });
    const prices = ok(new Map([['ETH', 3000], ['USDC', 1], ['EURC', 1.1], ['XLM', 0.3], ['S', 0.025], ['USDT', 1]]));
    const empty = { amounts: new Map<string, bigint>() };
    const stellar = ok({ balances: new Map(), spendableXlm: 0n } as never);
    const sonic = ok({ amounts: new Map([['sonic:S', 4n * 10n ** 18n], ['sonic:wS', 4n * 10n ** 18n], ['sonic:WETH', 10n ** 15n]]) });
    expect(totalUsd({ prices, base: ok(empty), arbitrum: ok(empty), stellar, sonic: { status: 'loading' } })).toBeUndefined();
    expect(totalUsd({ prices, base: ok(empty), arbitrum: ok(empty), stellar, sonic })).toBeCloseTo(0.1 + 0.1 + 3, 6);
  });

  it('keeps 2 S back for gas, and values wS at S and Sonic’s fee in S with Journear’s prices', () => {
    expect(GAS_RESERVE.sonic).toBe(2n * 10n ** 18n);
    const demo = {
      txCapUsdMicros: '9990000',
      prices: { assets: { S: { usdMicros: '24700', source: 'live' }, ETH: { usdMicros: '3000000000', source: 'live' } } },
    } as unknown as MainnetDemo;
    expect(hanaPricing(demo, t('sonic:wS'))).toMatchObject({ priceMicros: 24_700n, feePriceMicros: 24_700n, feeDecimals: 18, maxFee: 2n * 10n ** 18n });
    expect(hanaPricing(demo, t('sonic:WETH'))).toMatchObject({ priceMicros: 3_000_000_000n, feePriceMicros: 24_700n });
    // An SDK before 0.10.0 is sent no S price: no Journear numbers, so the page falls back to Sodax's oracle.
    expect(hanaPricing({ ...demo, prices: { assets: { ETH: { usdMicros: '1', source: 'live' } } } } as unknown as MainnetDemo, t('sonic:S'))).toBeNull();
  });
});

describe('the USDC bridge, both ways', () => {
  const bridgeArgs = (from: string, to: string, amountIn: bigint): BridgeArgs => ({
    pair: { from: t(from), to: t(to) },
    srcAddress: from.startsWith('stellar') ? G : EVM,
    dstAddress: to.startsWith('stellar') ? G : EVM,
    amountIn,
  });

  it('from Sonic: approves the user’s router wallet first (isAllowanceValid, then the approval), then route', async () => {
    const a = bridgeArgs('sonic:USDC', 'base:USDC', 5_000_000n);
    expect(bridgeParams(a)).toEqual({
      srcChainKey: ChainKeys.SONIC_MAINNET,
      dstChainKey: ChainKeys.BASE_MAINNET,
      srcAddress: EVM,
      srcToken: t('sonic:USDC').sodaxAddress,
      amount: 5_000_000n,
      dstToken: t('base:USDC').sodaxAddress,
      recipient: EVM,
    });
    await expect(checkBridgeApproval(a)).resolves.toEqual({ ok: true, needed: true, tx: APPROVE_ROUTER });
    expect(sodax.bridge.hubProvider.getUserHubWalletAddress).toHaveBeenCalledWith(EVM, ChainKeys.SONIC_MAINNET);
    expect(sodax.bridge.isAllowanceValid).toHaveBeenCalledWith({ params: bridgeParams(a), raw: true });
    expect(sodax.bridge.buildApproveTxs).toHaveBeenCalledWith({ params: bridgeParams(a), raw: true });
    const r = await buildBridge(a);
    expect(r).toMatchObject({ ok: true, bridge: { chain: 'sonic', dstChain: 'base', delivered: 5_000_000n, tx: { data: '0xroute' }, routerWallet: ROUTER_WALLET } });
    expect(sodax.bridge.createBridgeIntent).toHaveBeenCalledWith({ params: bridgeParams(a), raw: true });
  });

  it('from Sonic, with the allowance in place: no approval', async () => {
    sodax.bridge.isAllowanceValid.mockResolvedValue({ ok: true, value: true });
    await expect(checkBridgeApproval(bridgeArgs('sonic:USDC', 'stellar:USDC', 1_000_000n))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.bridge.buildApproveTxs).not.toHaveBeenCalled();
  });

  it('to Sonic from Base and from Stellar: delivered to the user’s EVM address, 1:1 in Sonic’s 6 decimals', async () => {
    const fromBase = await buildBridge(bridgeArgs('base:USDC', 'sonic:USDC', 2_500_000n));
    expect(fromBase).toMatchObject({ ok: true, bridge: { chain: 'base', dstChain: 'sonic', dstAddress: EVM, delivered: 2_500_000n } });
    expect(sodax.bridge.createBridgeIntent).toHaveBeenLastCalledWith({ params: expect.objectContaining({ srcChainKey: ChainKeys.BASE_MAINNET, dstChainKey: ChainKeys.SONIC_MAINNET, recipient: EVM }), raw: true });
    const fromStellar = await buildBridge(bridgeArgs('stellar:USDC', 'sonic:USDC', 25_000_000n));
    expect(fromStellar).toMatchObject({ ok: true, bridge: { chain: 'stellar', dstChain: 'sonic', delivered: 2_500_000n } });
    // A Stellar source never asks for an approval.
    sodax.bridge.isAllowanceValid.mockClear();
    await expect(checkBridgeApproval(bridgeArgs('stellar:USDC', 'sonic:USDC', 1n))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.bridge.isAllowanceValid).not.toHaveBeenCalled();
  });

  it('from Sonic, end to end on one wallet: the approval is sent and mined, then the route, linked on SonicScan', async () => {
    const a = bridgeArgs('sonic:USDC', 'base:USDC', 5_000_000n);
    const approval = await checkBridgeApproval(a);
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    const sonic = fakeWallet();
    await expect(sendApproval(approval, sonic)).resolves.toMatchObject({ ok: true });
    expect(sodax.bridge.createBridgeIntent).not.toHaveBeenCalled();
    const built = await buildBridge(a);
    if (!built.ok) throw new Error('expected a build');
    const hash = await sendSwap(built.bridge, { base: fakeWallet(), sonic, arbitrum: fakeWallet(), stellar: {} as SwapWallets['stellar'] });
    expect(sonic.sent.map((x) => x.data)).toEqual([APPROVE_ROUTER.data, '0xroute']);
    expect(txUrl(built.bridge.chain, hash)).toBe(`https://sonicscan.org/tx/${hash}`);
  });

  it('to Sonic from Base: sent with the Base wallet and linked on Basescan; the USDC lands on Sonic', async () => {
    sodax.bridge.isAllowanceValid.mockResolvedValue({ ok: true, value: true });
    const a = bridgeArgs('base:USDC', 'sonic:USDC', 2_500_000n);
    await expect(checkBridgeApproval(a)).resolves.toEqual({ ok: true, needed: false });
    const built = await buildBridge(a);
    if (!built.ok) throw new Error('expected a build');
    const base = fakeWallet();
    const sonic = fakeWallet();
    const hash = await sendSwap(built.bridge, { base, sonic, arbitrum: fakeWallet(), stellar: {} as SwapWallets['stellar'] });
    expect(base.sent).toHaveLength(1);
    expect(sonic.sent).toHaveLength(0);
    expect(txUrl(built.bridge.chain, hash)).toBe(`https://basescan.org/tx/${hash}`);
    expect(accountUrl(built.bridge.dstChain, EVM)).toBe(`https://sonicscan.org/address/${EVM}`);
  });

  it('before SDK 0.10.0 (no 146 in the demo) a bridge from Sonic says Journear will refuse; with it, it doesn’t', () => {
    const demo = (evmChains: number[]) =>
      ({ evmChains, stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015', txCapUsd: '9.99', prices: null }) as unknown as MainnetDemo;
    const line = (chains: number[], token = t('sonic:USDC')) =>
      sendStepLine({ built: true, approvalPending: false, signsHere: demoAllows({ demo: demo(chains), known: true }, token.chain), flow: 'bridge', token, capText: '$9.99' });
    expect(line([8453])).toBe('Journear will refuse this before signing: its mainnet demo doesn’t sign on Sonic for this app.');
    expect(line([8453, 146])).toBe('Journear values the transaction (at most $9.99) and shows it for approval; it then goes out on Sonic.');
    expect(line([8453], t('base:USDC'))).toBe('Journear values the transaction (at most $9.99) and shows it for approval; it then goes out on Base.');
    // The approval comes first, then the build.
    expect(sendStepLine({ built: true, approvalPending: true, signsHere: true, flow: 'bridge', token: t('sonic:USDC'), capText: '$9.99' })).toBe('Approve USDC first (step 2).');
    expect(sendStepLine({ built: false, approvalPending: false, signsHere: null, flow: 'bridge', token: t('sonic:USDC'), capText: '$9.99' })).toBe('Build the bridge first.');
    // A Sonic ERC-20 on an SDK without 146: the refusal, not “Approve first”.
    expect(sendStepLine({ built: true, approvalPending: true, signsHere: false, flow: 'bridge', token: t('sonic:USDT'), capText: '$9.99' })).toBe(
      'Journear will refuse this before signing: its mainnet demo doesn’t sign on Sonic for this app.',
    );
  });

  it('bridges a symbol only into the same symbol: Sonic’s USDT to Base’s USDC is no bridge', async () => {
    await expect(buildBridge(bridgeArgs('sonic:USDT', 'base:USDC', 1_000_000n))).resolves.toMatchObject({ ok: false, code: 'NOT_BRIDGEABLE' });
  });
});

describe('the approval Sodax built is read back before Journear sees it', () => {
  const a = swapArgs('sonic:USDT', 'base:USDC');
  const refusedWith = async (approveTx: EvmRawTransaction, resetTx?: EvmRawTransaction) => {
    sodax.swaps.buildApproveTxs.mockResolvedValue({ ok: true, value: resetTx ? { approveTx, resetTx } : { approveTx } });
    return checkApproval(a);
  };

  it('refuses another spender, another amount, another token, another sender, S attached or trailing bytes', async () => {
    for (const bad of [
      approveTx(USDT, ASSET_MANAGER, 5_000_000n),
      approveTx(USDT, INTENTS, 5_000_001n),
      approveTx(USDT, INTENTS, 2n ** 256n - 1n),
      approveTx(t('sonic:USDC').contract!, INTENTS, 5_000_000n),
      { ...APPROVE_USDT, from: '0x000000000000000000000000000000000000dEaD' as const },
      { ...APPROVE_USDT, value: 1n },
      { ...APPROVE_USDT, data: `${APPROVE_USDT.data}00` as `0x${string}` },
      { ...APPROVE_USDT, data: encodeFunctionData({ abi: parseAbi(['function transfer(address to, uint256 amount)']), functionName: 'transfer', args: [INTENTS, 5_000_000n] }) },
    ])
      await expect(refusedWith(bad)).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
  });

  it('refuses a reset that isn’t approve(spender, 0)', async () => {
    await expect(refusedWith(APPROVE_USDT, approveTx(USDT, INTENTS, 1n))).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
    await expect(refusedWith(APPROVE_USDT, approveTx(USDT, ASSET_MANAGER, 0n))).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
  });

  it('expects the asset manager on Base, and for a bridge from Sonic the user’s router wallet, not the Intents contract', async () => {
    sodax.swaps.buildApproveTxs.mockResolvedValue({ ok: true, value: { approveTx: approveTx(t('base:USDC').contract!, ASSET_MANAGER, 5_000_000n) } });
    await expect(checkApproval(swapArgs('base:USDC', 'sonic:USDC'))).resolves.toMatchObject({ ok: true, needed: true });
    sodax.bridge.buildApproveTxs.mockResolvedValue({ ok: true, value: { approveTx: approveTx(t('sonic:USDC').contract!, INTENTS, 5_000_000n) } });
    const bridge = { pair: { from: t('sonic:USDC'), to: t('base:USDC') }, srcAddress: EVM, dstAddress: EVM, amountIn: 5_000_000n };
    await expect(checkBridgeApproval(bridge)).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
  });
});

describe('a send from Sonic after Sodax’s backend doesn’t take it', () => {
  const builtSwap = (chain: 'sonic' | 'base') => ({ chain, dstChain: 'base', intent: {}, relayData: { address: '0xhub', payload: '0x' } }) as unknown as BuiltSwap;

  beforeEach(() => {
    Object.assign(sodax.swaps, {
      hubProvider: { publicClient: { waitForTransactionReceipt: vi.fn(async () => ({ status: 'success' })) } },
      postExecution: vi.fn(async () => ({ ok: true, value: {} })),
      relayerApiEndpoint: 'https://relayer.example',
    });
    Object.assign(sodax, {
      api: {
        swaps: { submitTx: vi.fn(async () => ({ ok: true, value: { success: false } })) },
        bridge: { submitTx: vi.fn() },
      },
    });
  });

  it('a swap: no spoke relay; waits for the Sonic receipt, then asks the solver with that hash', async () => {
    const wait = (sodax.swaps as any).hubProvider.publicClient.waitForTransactionReceipt;
    const order: string[] = [];
    wait.mockImplementation(async () => (order.push('receipt'), { status: 'success' }));
    (sodax.swaps as any).postExecution.mockImplementation(async () => (order.push('post'), { ok: true, value: {} }));
    await expect(submitToSodax(builtSwap('sonic'), '0xsonictx', EVM)).resolves.toEqual({ ok: true, via: 'hub' });
    expect(h.relay).not.toHaveBeenCalled();
    expect(wait).toHaveBeenCalledWith({ hash: '0xsonictx', timeout: 120_000 });
    expect((sodax.swaps as any).postExecution).toHaveBeenCalledWith({ intent_tx_hash: '0xsonictx' });
    expect(order).toEqual(['receipt', 'post']);
  });

  it('a swap whose Sonic transaction reverted, or whose receipt never came, is not handed to the solver', async () => {
    const wait = (sodax.swaps as any).hubProvider.publicClient.waitForTransactionReceipt;
    wait.mockResolvedValue({ status: 'reverted' });
    await expect(submitToSodax(builtSwap('sonic'), '0xsonictx', EVM)).resolves.toMatchObject({ ok: false });
    wait.mockRejectedValue(new Error('Timed out while waiting for transaction'));
    await expect(submitToSodax(builtSwap('sonic'), '0xsonictx', EVM)).resolves.toMatchObject({ ok: false });
    expect((sodax.swaps as any).postExecution).not.toHaveBeenCalled();
  });

  it('a swap from Base still relays through the spoke', async () => {
    h.relay.mockResolvedValue({ ok: true, value: { dst_tx_hash: '0xhubtx' } });
    await expect(submitToSodax(builtSwap('base'), '0xbasetx', EVM)).resolves.toEqual({ ok: true, via: 'relay' });
    expect(h.relay).toHaveBeenCalledWith(expect.objectContaining({ chainKey: ChainKeys.BASE_MAINNET }));
    expect((sodax.swaps as any).postExecution).toHaveBeenCalledWith({ intent_tx_hash: '0xhubtx' });
  });

  it('a bridge from Sonic submits nothing at all: route ran the hub calls on Sonic', async () => {
    await expect(submitBridge({ chain: 'sonic' } as BuiltBridge, '0xsonictx', EVM)).resolves.toEqual({ ok: true, via: 'hub' });
    expect((sodax as any).api.bridge.submitTx).not.toHaveBeenCalled();
    expect(h.relay).not.toHaveBeenCalled();
  });

  it('says so in the hand-off step', () => {
    const t0 = (flow: 'swap' | 'bridge') => ({ flow, submit: { status: 'done', result: { ok: true, via: 'hub' } } }) as unknown as Tracking;
    expect(handOffLine(t0('swap'), false).text).toBe('Sent on Sonic. Asked the solver to fill it.');
    expect(handOffLine(t0('bridge'), true).text).toBe('Sent on Sonic. Nothing to relay.');
  });
});
