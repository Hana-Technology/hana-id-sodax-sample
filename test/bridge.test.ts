import { ChainKeys, DETAILED_STATUS_NOT_DELIVERED, encodeAddress, Sodax } from '@sodax/sdk';
import { encodeFunctionData, parseAbi } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bridgeLimit,
  bridgeProgress,
  bridgeStatus,
  buildBridge,
  checkBridgeApproval,
  submitBridge,
  type BridgeArgs,
  type BuiltBridge,
} from '../src/sodax/bridge';
import { noteSodaxFailure, resetSodaxCooldown, sodaxCooldownLeft } from '../src/sodax/cooldown';
import { bridgeOutput, limitInToken, withinBridgeLimit } from '../src/sodax/limits';
import { tokenById } from '../src/sodax/tokens';

// No Sodax API or RPC is touched here: anything that tried would hit this.
const blocked = vi.fn(() => {
  throw new Error('network blocked');
});
vi.stubGlobal('fetch', blocked);

const h = vi.hoisted(() => ({ relay: vi.fn(), sodax: {} as Record<string, any> }));
vi.mock('../src/sodax/sodax', () => ({ getSodax: async () => h.sodax }));
vi.mock('@sodax/sdk', async (orig) => ({ ...(await orig<typeof import('@sodax/sdk')>()), relayTxAndWaitPacket: h.relay }));

const baseUsdc = tokenById('base:USDC');
const stellarUsdc = tokenById('stellar:USDC');
const EVM = '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3';
const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const baseToStellar: BridgeArgs = { pair: { from: baseUsdc, to: stellarUsdc }, srcAddress: EVM, dstAddress: G, amountIn: 5_000_000n };
const stellarToBase: BridgeArgs = { pair: { from: stellarUsdc, to: baseUsdc }, srcAddress: G, dstAddress: EVM, amountIn: 50_000_000n };
const LIMIT = { amount: 1_000_000_000n, decimals: 6, type: 'DEPOSIT_LIMIT' as const };
const relayData = { address: '0xhub', payload: '0xabcd' };
const ASSET_MANAGER = '0x7777777777777777777777777777777777777777';
const APPROVE_DATA = encodeFunctionData({ abi: parseAbi(['function approve(address spender, uint256 amount)']), functionName: 'approve', args: [ASSET_MANAGER, 5_000_000n] });

function fakeSodax() {
  const tokens: Record<string, { chainKey: string; address: string }> = {
    [`${ChainKeys.BASE_MAINNET}:USDC`]: { chainKey: ChainKeys.BASE_MAINNET, address: baseUsdc.sodaxAddress },
    [`${ChainKeys.STELLAR_MAINNET}:USDC`]: { chainKey: ChainKeys.STELLAR_MAINNET, address: stellarUsdc.sodaxAddress },
  };
  return {
    config: {
      findSupportedTokenBySymbol: vi.fn((chain: string, symbol: string) => tokens[`${chain}:${symbol}`]),
      relay: { relayerApiEndpoint: 'https://relayer.example' },
      getChainConfig: vi.fn(() => ({ addresses: { assetManager: ASSET_MANAGER } })),
    },
    bridge: {
      isBridgeable: vi.fn(() => true),
      getBridgeableAmount: vi.fn(async () => ({ ok: true, value: LIMIT })),
      isAllowanceValid: vi.fn(async () => ({ ok: true, value: false })),
      buildApproveTxs: vi.fn(async () => ({ ok: true, value: { approveTx: { from: EVM, to: baseUsdc.sodaxAddress, value: 0n, data: APPROVE_DATA } } as { approveTx: unknown; resetTx?: unknown } })),
      createBridgeIntent: vi.fn(async () => ({ ok: true, value: { tx: { from: EVM, to: '0xam', value: 0n, data: '0xcall' }, relayData } })),
      getDetailedStatus: vi.fn(),
    },
    api: { bridge: { submitTx: vi.fn(async () => ({ ok: true, value: { success: true, data: { status: 'inserted', message: '' } } })) } },
  };
}
let sodax: ReturnType<typeof fakeSodax>;

beforeEach(() => {
  resetSodaxCooldown();
  vi.clearAllMocks();
  sodax = fakeSodax();
  h.sodax = sodax;
});

describe('bridgeOutput: 1:1 after the decimals change', () => {
  it('scales up from Base to Stellar', () => {
    expect(bridgeOutput(5_000_000n, 6, 7)).toBe(50_000_000n);
  });

  it('scales down from Stellar to Base, rounding down', () => {
    expect(bridgeOutput(50_000_000n, 7, 6)).toBe(5_000_000n);
    expect(bridgeOutput(12_345_678n, 7, 6)).toBe(1_234_567n);
    expect(bridgeOutput(9n, 7, 6)).toBe(0n);
  });
});

describe('the limit is compared at limit.decimals', () => {
  it('compares across different decimals', () => {
    const limit = { amount: 100n * 10n ** 18n, decimals: 18, type: 'WITHDRAWAL_LIMIT' as const };
    expect(withinBridgeLimit(100_000_000n, 6, limit)).toBe(true);
    expect(withinBridgeLimit(100_000_001n, 6, limit)).toBe(false);
    expect(withinBridgeLimit(1_000_000_000n, 7, limit)).toBe(true);
    expect(withinBridgeLimit(1_000_000_001n, 7, limit)).toBe(false);
  });

  it('allows the limit itself, in the limit’s decimals', () => {
    const limit = { amount: 5_000_000n, decimals: 6, type: 'DEPOSIT_LIMIT' as const };
    expect(withinBridgeLimit(5_000_000n, 6, limit)).toBe(true);
    expect(withinBridgeLimit(50_000_000n, 7, limit)).toBe(true);
    expect(withinBridgeLimit(50_000_001n, 7, limit)).toBe(false);
  });

  it('treats a used-up or negative limit as nothing available', () => {
    const none = { amount: -5n, decimals: 6, type: 'DEPOSIT_LIMIT' as const };
    expect(limitInToken(none, 6)).toBe(0n);
    expect(withinBridgeLimit(1n, 6, none)).toBe(false);
    expect(withinBridgeLimit(0n, 6, { ...none, amount: 0n })).toBe(true);
  });

  it('expresses the limit in the token’s decimals, rounding down', () => {
    expect(limitInToken({ amount: 1_234_567n, decimals: 6, type: 'DEPOSIT_LIMIT' }, 7)).toBe(12_345_670n);
    expect(limitInToken({ amount: 12_345_678n, decimals: 7, type: 'DEPOSIT_LIMIT' }, 6)).toBe(1_234_567n);
  });
});

describe('bridgeable pairs, from the config packaged in @sodax/sdk', () => {
  const real = new Sodax();
  const find = (chain: 'base' | 'stellar', symbol: string) => real.config.findSupportedTokenBySymbol(chain === 'base' ? ChainKeys.BASE_MAINNET : ChainKeys.STELLAR_MAINNET, symbol)!;

  it('bridges USDC ⇄ USDC', () => {
    expect(real.bridge.isBridgeable({ from: find('base', 'USDC'), to: find('stellar', 'USDC') })).toBe(true);
    expect(real.bridge.isBridgeable({ from: find('stellar', 'USDC'), to: find('base', 'USDC') })).toBe(true);
  });

  it('doesn’t bridge EURC, or USDC to EURC', () => {
    expect(real.bridge.isBridgeable({ from: find('base', 'EURC'), to: find('stellar', 'EURC') })).toBe(false);
    expect(real.bridge.isBridgeable({ from: find('base', 'USDC'), to: find('stellar', 'EURC') })).toBe(false);
  });

  it('uses the demo’s own addresses for USDC', () => {
    expect(find('base', 'USDC').address.toLowerCase()).toBe(baseUsdc.sodaxAddress.toLowerCase());
    expect(find('stellar', 'USDC').address).toBe(stellarUsdc.sodaxAddress);
  });
});

describe('bridgeLimit', () => {
  it('reads Sodax’s limit with Sodax’s own tokens', async () => {
    await expect(bridgeLimit(baseToStellar.pair)).resolves.toEqual({ ok: true, limit: LIMIT });
    expect(sodax.bridge.getBridgeableAmount).toHaveBeenCalledWith(
      expect.objectContaining({ address: baseUsdc.sodaxAddress }),
      expect.objectContaining({ address: stellarUsdc.sodaxAddress }),
    );
  });

  it('holds off during the Sodax cooldown, without calling', async () => {
    noteSodaxFailure();
    const r = await bridgeLimit(baseToStellar.pair);
    expect(r).toMatchObject({ ok: false, code: 'SODAX_UNAVAILABLE' });
    expect(sodax.bridge.getBridgeableAmount).not.toHaveBeenCalled();
  });

  it('refuses a pair that isn’t USDC ⇄ USDC, and one Sodax’s config says no to', async () => {
    await expect(bridgeLimit({ from: tokenById('base:EURC'), to: tokenById('stellar:EURC') })).resolves.toMatchObject({ ok: false, code: 'NOT_BRIDGEABLE' });
    sodax.bridge.isBridgeable.mockReturnValue(false);
    await expect(bridgeLimit(baseToStellar.pair)).resolves.toMatchObject({ ok: false, code: 'NOT_BRIDGEABLE' });
    expect(sodax.bridge.getBridgeableAmount).not.toHaveBeenCalled();
  });

  describe('a failed read', () => {
    const down = { ok: false, error: { code: 'LOOKUP_FAILED', message: 'rpc down' } } as never;
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it('is asked once more after 2 s, unseen when that works', async () => {
      sodax.bridge.getBridgeableAmount.mockResolvedValueOnce(down);
      const r = bridgeLimit(baseToStellar.pair);
      await vi.advanceTimersByTimeAsync(1_900);
      expect(sodax.bridge.getBridgeableAmount).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(100);
      await expect(r).resolves.toEqual({ ok: true, limit: LIMIT });
      expect(sodax.bridge.getBridgeableAmount).toHaveBeenCalledTimes(2);
    });

    it('passes on Sodax’s error when the second fails too, and doesn’t start the cooldown', async () => {
      sodax.bridge.getBridgeableAmount.mockResolvedValue(down);
      const r = bridgeLimit(baseToStellar.pair);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(r).resolves.toEqual({ ok: false, code: 'LOOKUP_FAILED', message: 'rpc down' });
      expect(sodax.bridge.getBridgeableAmount).toHaveBeenCalledTimes(2);
      expect(sodaxCooldownLeft()).toBe(0);
    });

    it('building doesn’t ask again: a failed limit read there fails the build at once', async () => {
      sodax.bridge.getBridgeableAmount.mockResolvedValue(down);
      const r = buildBridge(baseToStellar);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(r).resolves.toMatchObject({ ok: false, code: 'LOOKUP_FAILED' });
      expect(sodax.bridge.getBridgeableAmount).toHaveBeenCalledTimes(1);
      expect(sodax.bridge.createBridgeIntent).not.toHaveBeenCalled();
    });
  });
});

describe('checkBridgeApproval', () => {
  it('returns the unsigned approve for USDC on Base when the allowance is short', async () => {
    const r = await checkBridgeApproval(baseToStellar);
    expect(r).toMatchObject({ ok: true, needed: true, tx: { data: APPROVE_DATA } });
    const expected = expect.objectContaining({ srcChainKey: ChainKeys.BASE_MAINNET, dstChainKey: ChainKeys.STELLAR_MAINNET, srcAddress: EVM, recipient: G, amount: 5_000_000n });
    expect(sodax.bridge.isAllowanceValid).toHaveBeenCalledWith({ params: expected, raw: true });
    expect(sodax.bridge.buildApproveTxs).toHaveBeenCalledWith({ params: expected, raw: true });
  });

  it('needs nothing when the allowance covers it', async () => {
    sodax.bridge.isAllowanceValid.mockResolvedValue({ ok: true, value: true });
    await expect(checkBridgeApproval(baseToStellar)).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.bridge.buildApproveTxs).not.toHaveBeenCalled();
  });

  it('never asks anything of a Stellar source (no approve, which would build a trustline)', async () => {
    await expect(checkBridgeApproval(stellarToBase)).resolves.toEqual({ ok: true, needed: false });
    expect(sodax.bridge.isAllowanceValid).not.toHaveBeenCalled();
    expect(sodax.bridge.buildApproveTxs).not.toHaveBeenCalled();
  });
});

describe('buildBridge', () => {
  it('builds raw, Base → Stellar, with the delivered amount', async () => {
    const r = await buildBridge(baseToStellar);
    expect(r).toMatchObject({ ok: true, bridge: { chain: 'base', dstChain: 'stellar', delivered: 50_000_000n, relayData, srcAddress: EVM, dstAddress: G } });
    const call = (sodax.bridge.createBridgeIntent.mock.calls as unknown as [{ params: Record<string, unknown>; raw: boolean }][])[0]![0];
    expect(call.raw).toBe(true);
    expect(call.params).toEqual({
      srcChainKey: ChainKeys.BASE_MAINNET,
      dstChainKey: ChainKeys.STELLAR_MAINNET,
      srcAddress: EVM,
      srcToken: baseUsdc.sodaxAddress,
      amount: 5_000_000n,
      dstToken: stellarUsdc.sodaxAddress,
      recipient: G,
    });
    expect(call).not.toHaveProperty('walletProvider');
  });

  it('builds Stellar → Base', async () => {
    const r = await buildBridge(stellarToBase);
    expect(r).toMatchObject({ ok: true, bridge: { chain: 'stellar', dstChain: 'base', delivered: 5_000_000n } });
  });

  it('refuses over the limit read at build time, in the limit’s decimals', async () => {
    sodax.bridge.getBridgeableAmount.mockResolvedValue({ ok: true, value: { amount: 4_999_999n, decimals: 6, type: 'DEPOSIT_LIMIT' } } as never);
    await expect(buildBridge(baseToStellar)).resolves.toMatchObject({ ok: false, code: 'OVER_BRIDGE_LIMIT' });
    expect(sodax.bridge.createBridgeIntent).not.toHaveBeenCalled();
  });

  it('won’t build a pair Sodax can’t bridge, or during the cooldown', async () => {
    sodax.bridge.isBridgeable.mockReturnValue(false);
    await expect(buildBridge(baseToStellar)).resolves.toMatchObject({ ok: false, code: 'NOT_BRIDGEABLE' });
    expect(sodax.bridge.createBridgeIntent).not.toHaveBeenCalled();
    sodax.bridge.isBridgeable.mockReturnValue(true);
    noteSodaxFailure();
    await expect(buildBridge(baseToStellar)).resolves.toMatchObject({ ok: false, code: 'SODAX_UNAVAILABLE' });
  });
});

describe('submitBridge', () => {
  const built = { chain: 'base', relayData } as BuiltBridge;

  it('hands the whole relay envelope to Sodax’s backend', async () => {
    await expect(submitBridge(built, '0xsrc', EVM)).resolves.toEqual({ ok: true, via: 'backend' });
    expect(sodax.api.bridge.submitTx).toHaveBeenCalledWith({ txHash: '0xsrc', srcChainKey: ChainKeys.BASE_MAINNET, walletAddress: EVM, relayData });
    expect(h.relay).not.toHaveBeenCalled();
  });

  it('falls back to the client relay when the backend doesn’t take it', async () => {
    sodax.api.bridge.submitTx.mockResolvedValue({ ok: true, value: { success: false, data: { status: 'inserted', message: 'no' } } });
    h.relay.mockResolvedValue({ ok: true, value: { dst_tx_hash: '0xhub' } });
    await expect(submitBridge(built, '0xsrc', EVM)).resolves.toEqual({ ok: true, via: 'relay' });
    expect(h.relay).toHaveBeenCalledWith(expect.objectContaining({ srcTxHash: '0xsrc', data: relayData, chainKey: ChainKeys.BASE_MAINNET, relayerApiEndpoint: 'https://relayer.example' }));
  });

  it('still relays when the backend can’t be reached, and starts the cooldown', async () => {
    sodax.api.bridge.submitTx.mockResolvedValue({ ok: false, error: { code: 'UNKNOWN', message: 'Failed to fetch' } } as never);
    h.relay.mockResolvedValue({ ok: true, value: { dst_tx_hash: '0xhub' } });
    await expect(submitBridge(built, '0xsrc', EVM)).resolves.toEqual({ ok: true, via: 'relay' });
    expect(sodaxCooldownLeft()).toBeGreaterThan(0);
  });

  it('runs during the cooldown: the funds have already left', async () => {
    noteSodaxFailure();
    await expect(submitBridge(built, '0xsrc', EVM)).resolves.toEqual({ ok: true, via: 'backend' });
  });

  it('reports a relay failure', async () => {
    sodax.api.bridge.submitTx.mockResolvedValue({ ok: false, error: { code: 'UNKNOWN', message: 'down' } } as never);
    h.relay.mockResolvedValue({ ok: false, error: { code: 'RELAY_FAILED', message: 'relay down' } });
    await expect(submitBridge(built, '0xsrc', EVM)).resolves.toEqual({ ok: false, code: 'RELAY_FAILED', message: 'relay down' });
  });
});

describe('bridgeProgress', () => {
  const backend = (status: string, extra: object = {}) => ({ source: 'backend' as const, data: { txHash: '0x', srcChainKey: 'x', status, processingAttempts: 1, ...extra } });

  it.each([
    ['pending', 'relaying'],
    ['relaying', 'relaying'],
    ['relayed', 'relaying'],
    ['executed', 'settled'],
    ['failed', 'failed'],
    ['some_future_state', 'relaying'],
  ])('%s → %s', (status, stage) => {
    expect(bridgeProgress(backend(status)).stage).toBe(stage);
  });

  it('carries the hub transaction and the reason', () => {
    expect(bridgeProgress(backend('executed', { result: { dstIntentTxHash: '0xhub' } }))).toMatchObject({ hubTxHash: '0xhub', source: 'backend', raw: 'executed' });
    expect(bridgeProgress(backend('failed', { failureReason: 'reverted', userMessage: 'Contact support' })).detail).toBe('Contact support');
    expect(bridgeProgress(backend('failed', { failureReason: 'reverted' })).detail).toBe('reverted');
  });

  it('a relay packet means settled on the hub', () => {
    const packet = { status: 'executed', dst_tx_hash: '0xhub2' } as never;
    expect(bridgeProgress({ source: 'relay', data: packet })).toEqual({ stage: 'settled', source: 'relay', raw: 'executed', hubTxHash: '0xhub2' });
  });

  it.each([
    ['pending', 'relaying'],
    ['submitted', 'relaying'],
    ['attested', 'relaying'],
    ['minted', 'settled'],
    ['swept', 'settled'],
  ])('an MPC-relay deposit record (Sodax 2.4.0) %s → %s', (status, stage) => {
    const record = { status, txs: stage === 'settled' ? { hubMint: { chain: 'sonic', hash: '0xmint', ts: 1 } } : {} } as never;
    expect(bridgeProgress({ source: 'mpcRelay', data: record })).toEqual({ stage, source: 'relay', raw: status, hubTxHash: stage === 'settled' ? '0xmint' : undefined });
  });
});

describe('bridgeStatus and the Sodax cooldown', () => {
  it('reads Sodax’s status for the source transaction', async () => {
    sodax.bridge.getDetailedStatus.mockResolvedValue({ ok: true, value: { source: 'backend', data: { status: 'executed' } } });
    await expect(bridgeStatus('stellar', '0xsrc')).resolves.toMatchObject({ stage: 'settled' });
    expect(sodax.bridge.getDetailedStatus).toHaveBeenCalledWith({ srcChainKey: ChainKeys.STELLAR_MAINNET, srcTxHash: '0xsrc' });
  });

  it('polls nothing during the cooldown, and says so', async () => {
    noteSodaxFailure();
    const r = await bridgeStatus('base', '0xsrc');
    expect(r).toMatchObject({ source: 'none', raw: 'paused', stage: 'relaying' });
    expect(r.detail).toMatch(/Paused until/);
    expect(sodax.bridge.getDetailedStatus).not.toHaveBeenCalled();
  });

  it('"not delivered yet" is an ordinary answer: no pause', async () => {
    sodax.bridge.getDetailedStatus.mockResolvedValue({ ok: false, error: { code: 'LOOKUP_FAILED', context: { reason: DETAILED_STATUS_NOT_DELIVERED } } });
    await expect(bridgeStatus('base', '0xsrc')).resolves.toMatchObject({ stage: 'relaying', source: 'none', raw: 'LOOKUP_FAILED' });
    expect(sodaxCooldownLeft()).toBe(0);
  });

  it('any other lookup failure starts the cooldown', async () => {
    sodax.bridge.getDetailedStatus.mockResolvedValue({ ok: false, error: { code: 'LOOKUP_FAILED', context: {} } });
    await bridgeStatus('base', '0xsrc');
    expect(sodaxCooldownLeft()).toBeGreaterThan(0);
  });

  it('a relay answer doesn’t end a pause, because it says nothing about Sodax’s API', async () => {
    sodax.bridge.getDetailedStatus.mockResolvedValue({ ok: true, value: { source: 'relay', data: { status: 'executed', dst_tx_hash: '0xh' } } });
    const until = Date.now() - 1;
    noteSodaxFailure(until - 30_000); // ended already, but the failure count stays
    await bridgeStatus('base', '0xsrc');
    noteSodaxFailure(0);
    expect(sodaxCooldownLeft(0)).toBe(60_000);
  });

  it('a backend answer ends a pause', async () => {
    sodax.bridge.getDetailedStatus.mockResolvedValue({ ok: true, value: { source: 'backend', data: { status: 'relaying' } } });
    noteSodaxFailure(0);
    await bridgeStatus('base', '0xsrc');
    noteSodaxFailure(0);
    expect(sodaxCooldownLeft(0)).toBe(30_000);
  });
});

describe('no network', () => {
  it('nothing above reached fetch', () => {
    expect(blocked).not.toHaveBeenCalled();
    expect(encodeAddress(ChainKeys.BASE_MAINNET, EVM)).toBeTruthy(); // the real SDK is still loaded for its encoders
  });
});
