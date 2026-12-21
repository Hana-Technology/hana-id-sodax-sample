// Arbitrum (42161) in the swap and bridge forms and the balances, against a fake Sodax and a fake wallet provider:
// nothing here reaches an RPC, Sodax's API or Journear.
import { ChainKeys, encodeAddress, type EvmRawTransaction, type IEvmWalletProvider } from '@sodax/sdk';
import type { MainnetDemo } from '@hana-id/web';
import { encodeFunctionData, parseAbi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountUrl, EXPLORER_NAMES, txUrl } from '../src/balances/links';
import { readEvmBalances, type EvmReader } from '../src/balances/base';
import { totalUsd } from '../src/balances/BalancesPanel';
import { addressOn, amountOf } from '../src/balances/useBalances';
import { ARBITRUM_MAINNET, buildConfig } from '../src/hana/config';
import { demoAllows, demoRefusalLine, demoRules, sendStepLine } from '../src/hana/mainnetDemo';
import { buildBridge, bridgeParams, checkBridgeApproval, submitBridge, type BridgeArgs } from '../src/sodax/bridge';
import { resetSodaxCooldown } from '../src/sodax/cooldown';
import { buildSwap, checkApproval, checkBuiltFor, evmWallet, sendApproval, sendSwap, submitToSodax, swapParams, type SwapArgs, type SwapWallets } from '../src/sodax/swap';
import { approvalText } from '../src/swap/approval';
import { GAS_RESERVE, hanaPricing } from '../src/swap/limits';
import { tokenById, tokensOn } from '../src/tokens';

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
const ARB_USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
const SONIC_USDC = '0x29219dd400f2Bf60E5a23d13Be72B486D4038894';
/** Each chain's asset manager in the fake config, so a test can tell Arbitrum's from Base's. */
const ASSET_MANAGERS: Record<string, string> = { [ChainKeys.BASE_MAINNET]: '0x7777777777777777777777777777777777777777', [ChainKeys.ARBITRUM_MAINNET]: '0x8888888888888888888888888888888888888888' };
const ARB_ASSET_MANAGER = ASSET_MANAGERS[ChainKeys.ARBITRUM_MAINNET]!;
const INTENTS = '0x6382D6ccD780758C5e8A6123c33ee8F4472F96ef';
const ROUTER_WALLET = '0x1111111111111111111111111111111111111111';
const APPROVE = parseAbi(['function approve(address spender, uint256 amount)']);
const approveTx = (token: string, spender: string, amount: bigint): EvmRawTransaction => ({
  from: EVM,
  to: token as `0x${string}`,
  value: 0n,
  data: encodeFunctionData({ abi: APPROVE, functionName: 'approve', args: [spender as `0x${string}`, amount] }),
});
const APPROVE_ARB_USDC = approveTx(ARB_USDC, ARB_ASSET_MANAGER, 5_000_000n);
const APPROVE_ROUTER = approveTx(SONIC_USDC, ROUTER_WALLET, 5_000_000n);
const intentTx = { from: EVM, to: ARB_ASSET_MANAGER, value: 0n, data: '0xintent' } as EvmRawTransaction;
const ChainKeyOf: Record<string, string> = { base: ChainKeys.BASE_MAINNET, arbitrum: ChainKeys.ARBITRUM_MAINNET, stellar: ChainKeys.STELLAR_MAINNET, sonic: ChainKeys.SONIC_MAINNET };

const swapArgs = (from: string, to: string, amountIn = 5_000_000n): SwapArgs => ({
  pair: { from: t(from), to: t(to) },
  srcAddress: from.startsWith('stellar') ? G : EVM,
  dstAddress: to.startsWith('stellar') ? G : EVM,
  amountIn,
  quoted: 4_000_000n,
});
const bridgeArgs = (from: string, to: string, amountIn: bigint): BridgeArgs => ({
  pair: { from: t(from), to: t(to) },
  srcAddress: from.startsWith('stellar') ? G : EVM,
  dstAddress: to.startsWith('stellar') ? G : EVM,
  amountIn,
});

function fakeSodax() {
  const lookup = (chain: string, symbol: string) => {
    const demo = [...tokensOn('base'), ...tokensOn('arbitrum'), ...tokensOn('stellar'), ...tokensOn('sonic')].find((x) => x.symbol === symbol && ChainKeyOf[x.chain] === chain);
    return demo && { chainKey: chain, address: demo.sodaxAddress, symbol, decimals: demo.decimals };
  };
  return {
    config: {
      findSupportedTokenBySymbol: vi.fn(lookup),
      relay: { relayerApiEndpoint: 'https://relayer.example' },
      solver: { intentsContract: INTENTS },
      getChainConfig: vi.fn((key: string) => ({ addresses: { assetManager: ASSET_MANAGERS[key] ?? '0x0000000000000000000000000000000000000bad' } })),
    },
    api: { bridge: { submitTx: vi.fn(async () => ({ ok: true, value: { success: true } })) }, swaps: { submitTx: vi.fn(async () => ({ ok: true, value: { success: true } })) } },
    swaps: {
      isAllowanceValid: vi.fn(async () => ({ ok: true, value: false })),
      buildApproveTxs: vi.fn(async () => ({ ok: true, value: { approveTx: APPROVE_ARB_USDC } as { approveTx: unknown; resetTx?: unknown } })),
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
      buildApproveTxs: vi.fn(async () => ({ ok: true, value: { approveTx: APPROVE_ARB_USDC } as { approveTx: unknown; resetTx?: unknown } })),
      createBridgeIntent: vi.fn(async () => ({ ok: true, value: { tx: { from: EVM, to: ARB_ASSET_MANAGER, value: 0n, data: '0xdeposit' }, relayData: { address: '0xhub', payload: '0x' } } })),
    },
  };
}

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

const wallets = () => {
  const w = { base: fakeWallet(), arbitrum: fakeWallet(), sonic: fakeWallet(), stellar: {} as SwapWallets['stellar'] };
  return w;
};

let sodax: ReturnType<typeof fakeSodax>;
beforeEach(() => {
  resetSodaxCooldown();
  vi.clearAllMocks();
  sodax = fakeSodax();
  h.sodax = sodax;
});

describe('Arbitrum in the page’s config', () => {
  it('is in createHana’s EVM chains on Offchain Labs’ public RPC (Sodax’s own default; no dRPC)', () => {
    expect(ARBITRUM_MAINNET).toMatchObject({ id: 42161, name: 'Arbitrum', rpcUrl: 'https://arb1.arbitrum.io/rpc', explorer: 'https://arbiscan.io' });
    const { hana } = buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_9fJk2mNpQrStUvWxYz', VITE_HANA_ENVIRONMENT: 'sandbox-dev' });
    expect(hana.evm?.chains).toContainEqual({ id: 42161, rpcUrl: 'https://arb1.arbitrum.io/rpc' });
    expect(ARBITRUM_MAINNET.rpcUrl).not.toMatch(/drpc\.org/);
  });

  it('links to Arbiscan and uses the user’s EVM address there', () => {
    expect(EXPLORER_NAMES.arbitrum).toBe('Arbiscan');
    expect(txUrl('arbitrum', '0xabc')).toBe('https://arbiscan.io/tx/0xabc');
    expect(accountUrl('arbitrum', EVM)).toBe(`https://arbiscan.io/address/${EVM}`);
    expect(addressOn('arbitrum', { evm: EVM, stellar: G })).toBe(EVM);
  });
});

describe('the mainnet demo on Arbitrum', () => {
  const demo = (evmChains: number[]) =>
    ({ evmChains, stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015', txCapUsd: '9.99', txCapUsdMicros: '9990000', pricesReviewedAt: '2026-12-14', pricesValidUntilMs: 0, prices: null }) as unknown as MainnetDemo;

  it('signs on Arbitrum only when the demo names 42161 (SDK 0.9.0 and later)', () => {
    expect(demoAllows({ demo: demo([8453]), known: true }, 'arbitrum')).toBe(false);
    expect(demoAllows({ demo: demo([8453, 42161]), known: true }, 'arbitrum')).toBe(true);
    expect(demoAllows({ demo: null, known: false }, 'arbitrum')).toBeNull();
    expect(demoRules(demo([8453, 42161, 146]))).toMatchObject({ networks: ['Base (8453)', 'Arbitrum (42161)', 'Sonic (146)', 'Stellar (public network)'], base: true, arbitrum: true, sonic: true });
  });

  it('on SDK 0.8.0 (no 42161 in the demo) says before the click that Journear will refuse; with it, it doesn’t', () => {
    const line = (chains: number[], token = t('arbitrum:USDC'), flow: 'swap' | 'bridge' = 'bridge') =>
      sendStepLine({ built: true, approvalPending: false, signsHere: demoAllows({ demo: demo(chains), known: true }, token.chain), flow, token, capText: '$9.99' });
    expect(line([8453])).toBe('Journear will refuse this before signing: its mainnet demo doesn’t sign on Arbitrum for this app.');
    expect(line([8453, 42161])).toBe('Journear values the transaction (at most $9.99) and shows it for approval; it then goes out on Arbitrum.');
    expect(line([8453], t('arbitrum:ETH'), 'swap')).toMatch(/doesn’t sign on Arbitrum/);
    // A swap to Arbitrum from Base is signed on Base: no refusal line.
    expect(line([8453], t('base:ETH'), 'swap')).toMatch(/goes out on Base/);
  });

  it('says Journear will refuse ahead of “Approve first”: an approval on 0.8.0 would be refused too', () => {
    const step = (chains: number[]) =>
      sendStepLine({ built: true, approvalPending: true, signsHere: demoAllows({ demo: demo(chains), known: true }, 'arbitrum'), flow: 'bridge', token: t('arbitrum:USDC'), capText: '$9.99' });
    expect(step([8453])).toBe(demoRefusalLine('arbitrum'));
    expect(step([8453])).toBe('Journear will refuse this before signing: its mainnet demo doesn’t sign on Arbitrum for this app.');
    expect(step([8453, 42161])).toBe('Approve USDC first (step 2).');
  });

  it('keeps 0.00005 ETH back for gas, as on Base, and values Arbitrum’s USDC and fee with Journear’s prices', () => {
    expect(GAS_RESERVE.arbitrum).toBe(GAS_RESERVE.base);
    const priced = {
      txCapUsdMicros: '9990000',
      prices: { assets: { USDC: { usdMicros: '1050000', source: 'live' }, ETH: { usdMicros: '3000000000', source: 'live' } } },
    } as unknown as MainnetDemo;
    expect(hanaPricing(priced, t('arbitrum:USDC'))).toMatchObject({ priceMicros: 1_050_000n, feePriceMicros: 3_000_000_000n, feeDecimals: 18, maxFee: 50_000_000_000_000n });
  });
});

describe('balances on Arbitrum', () => {
  it('reads ETH as the coin and USDC and USDT by balanceOf, for the user’s EVM address', async () => {
    const balances: Record<string, bigint> = { [ARB_USDC]: 4_000_000n, '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9': 1_500_000n };
    const reader = {
      getBalance: vi.fn(async ({ address }: { address: string }) => (address === EVM ? 2n * 10n ** 15n : 0n)),
      readContract: vi.fn(async ({ address, functionName, args }: { address: string; functionName: string; args: string[] }) => {
        expect(functionName).toBe('balanceOf');
        expect(args).toEqual([EVM]);
        return balances[address]!;
      }),
    } as unknown as EvmReader;
    const read = await readEvmBalances('arbitrum', EVM, tokensOn('arbitrum'), reader);
    expect([...read.amounts]).toEqual([
      ['arbitrum:ETH', 2n * 10n ** 15n],
      ['arbitrum:USDC', 4_000_000n],
      ['arbitrum:USDT', 1_500_000n],
    ]);
    expect(amountOf({ arbitrum: read }, 'arbitrum:USDC')).toBe(4_000_000n);
    // Base's and Arbitrum's balances are read apart, though the address is the same.
    expect(amountOf({ base: { amounts: new Map([['base:USDC', 1n]]) } }, 'arbitrum:USDC')).toBeUndefined();
  });

  it('counts Arbitrum in the total, and waits for it like every other chain', () => {
    const ok = <T,>(value: T) => ({ status: 'ok' as const, value });
    const prices = ok(new Map([['ETH', 3000], ['USDC', 1], ['USDT', 1]]));
    const empty = ok({ amounts: new Map<string, bigint>() });
    const stellar = ok({ balances: new Map(), spendableXlm: 0n } as never);
    const arbitrum = ok({ amounts: new Map([['arbitrum:ETH', 10n ** 15n], ['arbitrum:USDC', 2_000_000n], ['arbitrum:USDT', 1_000_000n]]) });
    expect(totalUsd({ prices, base: empty, arbitrum: { status: 'loading' }, sonic: empty, stellar })).toBeUndefined();
    expect(totalUsd({ prices, base: empty, arbitrum, sonic: empty, stellar })).toBeCloseTo(3 + 2 + 1, 6);
  });
});

describe('swaps from Arbitrum', () => {
  it('approves Arbitrum’s own asset manager for USDC (not Base’s), sends the approval and the swap with the Arbitrum wallet', async () => {
    const a = swapArgs('arbitrum:USDC', 'stellar:XLM');
    expect(swapParams(a, 1n)).toMatchObject({ srcChainKey: ChainKeys.ARBITRUM_MAINNET, dstChainKey: ChainKeys.STELLAR_MAINNET, inputToken: ARB_USDC, dstAddress: G });
    const approval = await checkApproval(a);
    expect(approval).toEqual({ ok: true, needed: true, tx: APPROVE_ARB_USDC });
    expect(sodax.config.getChainConfig).toHaveBeenCalledWith(ChainKeys.ARBITRUM_MAINNET);
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    const w = wallets();
    await expect(sendApproval(approval, evmWallet('arbitrum', w))).resolves.toMatchObject({ ok: true });
    const built = await buildSwap(a);
    if (!built.ok) throw new Error('expected a build');
    expect(built.swap).toMatchObject({ chain: 'arbitrum', dstChain: 'stellar', srcAddress: EVM, dstAddress: G });
    expect(checkBuiltFor(built.swap, { srcAddress: EVM, dstAddress: G })).toBeNull();
    const hash = await sendSwap(built.swap, w);
    expect(w.arbitrum.sent.map((x) => x.data)).toEqual([APPROVE_ARB_USDC.data, '0xintent']);
    expect(w.base.sent).toHaveLength(0);
    expect(txUrl(built.swap.chain, hash)).toBe(`https://arbiscan.io/tx/${hash}`);
  });

  it('refuses an approval to Base’s asset manager for a swap from Arbitrum', async () => {
    sodax.swaps.buildApproveTxs.mockResolvedValue({ ok: true, value: { approveTx: approveTx(ARB_USDC, ASSET_MANAGERS[ChainKeys.BASE_MAINNET]!, 5_000_000n) } });
    await expect(checkApproval(swapArgs('arbitrum:USDC', 'base:ETH'))).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
  });

  it('ETH on Arbitrum needs no approval; swaps to Base and to Sonic go to the user’s own EVM address there', async () => {
    await expect(checkApproval(swapArgs('arbitrum:ETH', 'base:USDC', 10n ** 15n))).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.swaps.isAllowanceValid).not.toHaveBeenCalled();
    for (const to of ['base:USDC', 'sonic:S']) {
      const built = await buildSwap(swapArgs('arbitrum:ETH', to, 10n ** 15n));
      expect(built).toMatchObject({ ok: true, swap: { chain: 'arbitrum', dstChain: to.split(':')[0], dstAddress: EVM } });
    }
    expect(sodax.swaps.createIntent).toHaveBeenLastCalledWith({ params: expect.objectContaining({ srcChainKey: ChainKeys.ARBITRUM_MAINNET, dstChainKey: ChainKeys.SONIC_MAINNET }), raw: true });
  });

  it('hands the sent swap to Sodax by Arbitrum’s chain key', async () => {
    const built = await buildSwap(swapArgs('arbitrum:ETH', 'stellar:USDC', 10n ** 15n));
    if (!built.ok) throw new Error('expected a build');
    await expect(submitToSodax(built.swap, '0xsent', EVM)).resolves.toMatchObject({ ok: true });
    expect(sodax.api.swaps.submitTx).toHaveBeenCalledWith(expect.objectContaining({ srcChainKey: ChainKeys.ARBITRUM_MAINNET }));
  });

  it('words the approval on Arbitrum', () => {
    expect(approvalText(t('arbitrum:USDC'), 'swap', false)).toBe('An ERC-20 on Arbitrum needs an allowance for Sodax’s asset manager on Arbitrum first: one more Journear approval, then the swap.');
    expect(approvalText(t('base:USDC'), 'swap', false)).toBe('An ERC-20 on Base needs an allowance for Sodax’s asset manager on Base first: one more Journear approval, then the swap.');
  });
});

describe('the USDC bridge between Arbitrum and Sonic, both ways', () => {
  it('Arbitrum → Sonic: approves Arbitrum’s asset manager, deposits on Arbitrum, delivered 1:1 to the user on Sonic', async () => {
    const a = bridgeArgs('arbitrum:USDC', 'sonic:USDC', 5_000_000n);
    expect(bridgeParams(a)).toEqual({
      srcChainKey: ChainKeys.ARBITRUM_MAINNET,
      dstChainKey: ChainKeys.SONIC_MAINNET,
      srcAddress: EVM,
      srcToken: ARB_USDC,
      amount: 5_000_000n,
      dstToken: SONIC_USDC,
      recipient: EVM,
    });
    const approval = await checkBridgeApproval(a);
    expect(approval).toEqual({ ok: true, needed: true, tx: APPROVE_ARB_USDC });
    expect(sodax.bridge.hubProvider.getUserHubWalletAddress).not.toHaveBeenCalled();
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    const w = wallets();
    await sendApproval(approval, evmWallet('arbitrum', w));
    const built = await buildBridge(a);
    if (!built.ok) throw new Error('expected a build');
    expect(built.bridge).toMatchObject({ chain: 'arbitrum', dstChain: 'sonic', dstAddress: EVM, delivered: 5_000_000n, symbol: 'USDC' });
    expect(built.bridge.routerWallet).toBeUndefined();
    const hash = await sendSwap(built.bridge, w);
    expect(w.arbitrum.sent.map((x) => x.data)).toEqual([APPROVE_ARB_USDC.data, '0xdeposit']);
    expect(w.sonic.sent).toHaveLength(0);
    expect(txUrl(built.bridge.chain, hash)).toBe(`https://arbiscan.io/tx/${hash}`);
    // Handed to Sodax's relay by Arbitrum's chain key.
    await expect(submitBridge(built.bridge, hash, EVM)).resolves.toEqual({ ok: true, via: 'backend' });
    expect(sodax.api.bridge.submitTx).toHaveBeenCalledWith(expect.objectContaining({ srcChainKey: ChainKeys.ARBITRUM_MAINNET, txHash: hash }));
  });

  it('Sonic → Arbitrum: approves the user’s own router wallet on Sonic first, then route, sent with the Sonic wallet', async () => {
    sodax.bridge.buildApproveTxs.mockResolvedValue({ ok: true, value: { approveTx: APPROVE_ROUTER } });
    sodax.bridge.createBridgeIntent.mockResolvedValue({ ok: true, value: { tx: { from: EVM, to: '0xC67C', value: 0n, data: '0xroute' }, relayData: { address: '0xhub', payload: '0x' } } });
    const a = bridgeArgs('sonic:USDC', 'arbitrum:USDC', 5_000_000n);
    expect(bridgeParams(a)).toMatchObject({ srcChainKey: ChainKeys.SONIC_MAINNET, dstChainKey: ChainKeys.ARBITRUM_MAINNET, dstToken: ARB_USDC, recipient: EVM });
    const approval = await checkBridgeApproval(a);
    expect(approval).toEqual({ ok: true, needed: true, tx: APPROVE_ROUTER });
    expect(sodax.bridge.hubProvider.getUserHubWalletAddress).toHaveBeenCalledWith(EVM, ChainKeys.SONIC_MAINNET);
    expect(approvalText(t('sonic:USDC'), 'bridge', false)).toMatch(/your own Sodax router wallet on Sonic/);
    if (!approval.ok || !approval.needed) throw new Error('expected an approval');
    const w = wallets();
    await sendApproval(approval, evmWallet('sonic', w));
    const built = await buildBridge(a);
    if (!built.ok) throw new Error('expected a build');
    expect(built.bridge).toMatchObject({ chain: 'sonic', dstChain: 'arbitrum', delivered: 5_000_000n, routerWallet: ROUTER_WALLET });
    const hash = await sendSwap(built.bridge, w);
    expect(w.sonic.sent.map((x) => x.data)).toEqual([APPROVE_ROUTER.data, '0xroute']);
    expect(w.arbitrum.sent).toHaveLength(0);
    // Nothing to relay from Sonic; the USDC lands on Arbitrum.
    await expect(submitBridge(built.bridge, hash, EVM)).resolves.toEqual({ ok: true, via: 'hub' });
    expect(accountUrl(built.bridge.dstChain, EVM)).toBe(`https://arbiscan.io/address/${EVM}`);
  });

  it('refuses a router-wallet approval to anyone else (the Intents contract, Arbitrum’s asset manager)', async () => {
    for (const spender of [INTENTS, ARB_ASSET_MANAGER]) {
      sodax.bridge.buildApproveTxs.mockResolvedValue({ ok: true, value: { approveTx: approveTx(SONIC_USDC, spender, 5_000_000n) } });
      await expect(checkBridgeApproval(bridgeArgs('sonic:USDC', 'arbitrum:USDC', 5_000_000n))).resolves.toMatchObject({ ok: false, code: 'APPROVAL_MISMATCH' });
    }
  });

  it('Arbitrum ⇄ Base and Arbitrum ⇄ Stellar build as bridges too, Stellar’s 7 decimals scaled to Arbitrum’s 6', async () => {
    sodax.bridge.isAllowanceValid.mockResolvedValue({ ok: true, value: true });
    await expect(buildBridge(bridgeArgs('arbitrum:USDC', 'base:USDC', 2_000_000n))).resolves.toMatchObject({ ok: true, bridge: { chain: 'arbitrum', dstChain: 'base', delivered: 2_000_000n } });
    await expect(buildBridge(bridgeArgs('stellar:USDC', 'arbitrum:USDC', 25_000_000n))).resolves.toMatchObject({ ok: true, bridge: { chain: 'stellar', dstChain: 'arbitrum', delivered: 2_500_000n } });
    await expect(buildBridge(bridgeArgs('arbitrum:USDC', 'stellar:USDC', 2_500_000n))).resolves.toMatchObject({ ok: true, bridge: { delivered: 25_000_000n } });
  });

  it('refuses a USDC bridge between Arbitrum and Solana or Sui (nothing new for them)', async () => {
    await expect(buildBridge(bridgeArgs('arbitrum:USDC', 'solana:USDC', 1_000_000n))).resolves.toMatchObject({ ok: false, code: 'NOT_BRIDGEABLE' });
  });
});
