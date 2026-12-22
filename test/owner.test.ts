import { ChainKeys, encodeAddress, encodeContractCalls, Erc20Service, EvmAssetManagerService, EvmVaultTokenService, type HubAddress, type RelayExtraData } from '@sodax/sdk';
import { describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi, toHex, type Hex } from 'viem';
import { checkBridgeBuiltFor, type BuiltBridge } from '../src/sodax/bridge';
import { checkBuiltFor, type BuiltSwap } from '../src/sodax/swap';
import { bridgeOwnerMismatch, bridgeRecipient, ownerMismatch } from '../src/sodax/owner';

// Public, well-known addresses: Sodax's asset manager on Base and Circle's USDC issuer on Stellar.
const EVM = '0x348BE44F63A458be9C1b13D6fD8e99048F297Bc3';
const G = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
const OTHER_EVM = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const OTHER_G = 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2';

describe('ownerMismatch', () => {
  const expected = { srcAddress: EVM, dstAddress: G, encodedSrc: '0xaa', encodedDst: '0xbb' };

  it('accepts a swap built for these wallets (hex compared case-insensitively)', () => {
    expect(ownerMismatch({ txFrom: EVM.toLowerCase(), intentSrc: '0xAA', intentDst: '0xbb' }, expected)).toBeNull();
  });

  it('refuses another payer, another intent source or another receiver', () => {
    expect(ownerMismatch({ txFrom: OTHER_EVM, intentSrc: '0xaa', intentDst: '0xbb' }, expected)).toMatch(/paid from another wallet/);
    expect(ownerMismatch({ txFrom: EVM, intentSrc: '0xcc', intentDst: '0xbb' }, expected)).toMatch(/another source wallet/);
    expect(ownerMismatch({ txFrom: EVM, intentSrc: '0xaa', intentDst: '0xcc' }, expected)).toMatch(/deliver to another wallet/);
  });
});

/** A BuiltSwap as buildSwap returns it, with only the fields the check reads being meaningful. */
function built(chain: 'base' | 'stellar', from: string, src: string, dst: string): BuiltSwap {
  const srcKey = chain === 'base' ? ChainKeys.BASE_MAINNET : ChainKeys.STELLAR_MAINNET;
  const dstKey = chain === 'base' ? ChainKeys.STELLAR_MAINNET : ChainKeys.BASE_MAINNET;
  return {
    chain,
    dstChain: chain === 'base' ? 'stellar' : 'base',
    srcAddress: src,
    dstAddress: dst,
    tx: { from, to: '0x0', value: 0n, data: '0x' } as BuiltSwap['tx'],
    intent: { srcAddress: encodeAddress(srcKey, src), dstAddress: encodeAddress(dstKey, dst) } as BuiltSwap['intent'],
    intentHash: '0x',
    relayData: { address: '0x', payload: '0x' },
    minOutputAmount: 0n,
    deadline: 0n,
  };
}

describe('checkBuiltFor', () => {
  it('passes a Base → Stellar swap built for the signed-in wallets', () => {
    expect(checkBuiltFor(built('base', EVM, EVM, G), { srcAddress: EVM, dstAddress: G })).toBeNull();
  });

  it('passes a Stellar → Base swap built for the signed-in wallets', () => {
    expect(checkBuiltFor(built('stellar', G, G, EVM), { srcAddress: G, dstAddress: EVM })).toBeNull();
  });

  it('refuses a swap built for previewed (or another account’s) addresses', () => {
    const preview = built('base', OTHER_EVM, OTHER_EVM, OTHER_G);
    expect(checkBuiltFor(preview, { srcAddress: EVM, dstAddress: G })).toMatch(/another wallet/);
    // Same payer, other receiver: still refused.
    expect(checkBuiltFor(built('base', EVM, EVM, OTHER_G), { srcAddress: EVM, dstAddress: G })).toMatch(/deliver to another wallet/);
    expect(checkBuiltFor(built('stellar', G, G, OTHER_EVM), { srcAddress: G, dstAddress: EVM })).toMatch(/deliver to another wallet/);
  });

  it('refuses when the transaction and the intent disagree', () => {
    const tampered = built('base', EVM, OTHER_EVM, G);
    expect(checkBuiltFor(tampered, { srcAddress: EVM, dstAddress: G })).toMatch(/another source wallet/);
  });

  it('refuses addresses it can’t encode', () => {
    expect(checkBuiltFor(built('stellar', G, G, EVM), { srcAddress: 'not-an-address', dstAddress: EVM })).not.toBeNull();
  });
});

// The bridge's hub calls, built with Sodax's own encoders, as `sodax.bridge.createBridgeIntent` lays them out.
const VAULT = '0xAbbb91c0617090F0028BDC27597Cd0D038F3A833';
const HUB_AM = '0x60c5681bD1DB4e50735c4cA3386005A4BA4937C0';
const BASE_HUB = '0x72E852545B024ddCbc5b70C1bCBDAA025164259C';
const STELLAR_HUB = '0x348007B53F25A9A857aB8eA81ec9E3CCBCf440f2';

/** 1,000,000 of the source's smallest units: 1 USDC from Base (6 decimals), 0.1 USDC from Stellar (7). */
const BRIDGED = 1_000_000n;
/** What arrives: 10,000,000 on Stellar (7 decimals) from Base, 100,000 on Base from Stellar. */
const deliveredFor = (srcHub: string) => (srcHub === BASE_HUB ? 10_000_000n : 100_000n);

function bridgePayload(srcHub: string, dstHub: string, encodedRecipient: string): Hex {
  const amount = BRIDGED;
  const w = amount * 10n ** (srcHub === BASE_HUB ? 12n : 11n);
  return encodeContractCalls([
    Erc20Service.encodeApprove(srcHub as HubAddress, VAULT as HubAddress, amount),
    EvmVaultTokenService.encodeDeposit(VAULT as HubAddress, srcHub as HubAddress, amount),
    EvmVaultTokenService.encodeWithdraw(VAULT as HubAddress, dstHub as HubAddress, w),
    EvmAssetManagerService.encodeTransfer(dstHub as HubAddress, encodedRecipient as Hex, deliveredFor(srcHub), HUB_AM as HubAddress),
  ]);
}

const SPOKE = parseAbi(['function transfer(address token, bytes to, uint256 amount, bytes data)']);

/** What Base's asset manager receives: the payload is an argument of the signed call. */
function baseTxData(payload: Hex): Hex {
  return encodeFunctionData({ abi: SPOKE, functionName: 'transfer', args: ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', toHex(new Uint8Array(32)), 1_000_000n, payload] });
}

/** Base64 of bytes around the payload, the way a Soroban transaction's XDR holds its `data` argument. */
function stellarTxData(payload: Hex): string {
  return Buffer.concat([Buffer.from('prefixbytes'), Buffer.from(payload.slice(2), 'hex'), Buffer.from('suffix')]).toString('base64');
}

function builtBridge(chain: 'base' | 'stellar', from: string, payload: Hex, data: string): BuiltBridge {
  return {
    builtAt: 0,
    chain,
    dstChain: chain === 'base' ? 'stellar' : 'base',
    srcAddress: from,
    dstAddress: '',
    tx: { from, to: '0x0', value: 0n, data } as BuiltBridge['tx'],
    relayData: { address: '0x', payload } as RelayExtraData,
    amountIn: BRIDGED,
    srcToken: '0x',
    delivered: deliveredFor(chain === 'base' ? BASE_HUB : STELLAR_HUB),
  };
}

describe('bridgeRecipient', () => {
  it('reads the recipient out of the hub calls: 20 bytes for Base', () => {
    expect(bridgeRecipient(bridgePayload(STELLAR_HUB, BASE_HUB, EVM))?.toLowerCase()).toBe(EVM.toLowerCase());
  });

  it('44-byte SCV_ADDRESS XDR for Stellar', () => {
    const encoded = encodeAddress(ChainKeys.STELLAR_MAINNET, G);
    expect((encoded.length - 2) / 2).toBe(44);
    expect(bridgeRecipient(bridgePayload(BASE_HUB, STELLAR_HUB, encoded))?.toLowerCase()).toBe(encoded.toLowerCase());
  });

  it('is null for anything that isn’t a hub transfer last', () => {
    expect(bridgeRecipient('0x')).toBeNull();
    expect(bridgeRecipient('not hex')).toBeNull();
    expect(bridgeRecipient(encodeContractCalls([]))).toBeNull();
    expect(bridgeRecipient(encodeContractCalls([Erc20Service.encodeApprove(BASE_HUB as HubAddress, VAULT as HubAddress, 1n)]))).toBeNull();
  });
});

describe('checkBridgeBuiltFor: a built bridge belongs only to the signed-in wallets', () => {
  const baseToStellar = bridgePayload(BASE_HUB, STELLAR_HUB, encodeAddress(ChainKeys.STELLAR_MAINNET, G));
  const stellarToBase = bridgePayload(STELLAR_HUB, BASE_HUB, encodeAddress(ChainKeys.BASE_MAINNET, EVM));
  const mine = { srcAddress: EVM, dstAddress: G };

  it('passes Base → Stellar built for these wallets', () => {
    expect(checkBridgeBuiltFor(builtBridge('base', EVM, baseToStellar, baseTxData(baseToStellar)), mine)).toBeNull();
  });

  it('passes Stellar → Base built for these wallets, from base64 XDR', () => {
    expect(checkBridgeBuiltFor(builtBridge('stellar', G, stellarToBase, stellarTxData(stellarToBase)), { srcAddress: G, dstAddress: EVM })).toBeNull();
  });

  it('refuses another payer', () => {
    expect(checkBridgeBuiltFor(builtBridge('base', OTHER_EVM, baseToStellar, baseTxData(baseToStellar)), mine)).toMatch(/paid from another wallet/);
  });

  it('refuses another recipient', () => {
    const elsewhere = bridgePayload(BASE_HUB, STELLAR_HUB, encodeAddress(ChainKeys.STELLAR_MAINNET, OTHER_G));
    expect(checkBridgeBuiltFor(builtBridge('base', EVM, elsewhere, baseTxData(elsewhere)), mine)).toMatch(/deliver to another wallet/);
  });

  it('refuses a transaction that doesn’t carry the payload it was checked against', () => {
    const elsewhere = bridgePayload(BASE_HUB, STELLAR_HUB, encodeAddress(ChainKeys.STELLAR_MAINNET, OTHER_G));
    expect(checkBridgeBuiltFor(builtBridge('base', EVM, baseToStellar, baseTxData(elsewhere)), mine)).toMatch(/doesn’t carry/);
  });

  it('refuses a payload it can’t read, and addresses it can’t encode', () => {
    expect(checkBridgeBuiltFor(builtBridge('base', EVM, '0xdeadbeef', baseTxData('0xdeadbeef')), mine)).toMatch(/couldn’t be read/);
    expect(checkBridgeBuiltFor(builtBridge('base', EVM, baseToStellar, baseTxData(baseToStellar)), { srcAddress: EVM, dstAddress: 'not-an-address' })).toMatch(/couldn’t be checked/);
  });

  it('refuses hub calls that differ from the SDK’s template: an extra call, another vault, another withdrawal or payout', () => {
    const recipient = encodeAddress(ChainKeys.STELLAR_MAINNET, G);
    const approve = Erc20Service.encodeApprove(BASE_HUB as HubAddress, VAULT as HubAddress, BRIDGED);
    const deposit = EvmVaultTokenService.encodeDeposit(VAULT as HubAddress, BASE_HUB as HubAddress, BRIDGED);
    const withdraw = (amount: bigint, vault = VAULT) => EvmVaultTokenService.encodeWithdraw(vault as HubAddress, STELLAR_HUB as HubAddress, amount);
    const payout = (amount: bigint) => EvmAssetManagerService.encodeTransfer(STELLAR_HUB as HubAddress, recipient as Hex, amount, HUB_AM as HubAddress);
    const OTHER_VAULT = '0x9999999999999999999999999999999999999999';
    for (const calls of [
      [approve, deposit, Erc20Service.encodeTransfer(VAULT as HubAddress, OTHER_EVM as HubAddress, 1n), withdraw(10n ** 18n), payout(10_000_000n)],
      [approve, deposit, withdraw(10n ** 18n - 1n), payout(10_000_000n)],
      [approve, deposit, withdraw(10n ** 18n), payout(9_999_999n)],
      [Erc20Service.encodeApprove(BASE_HUB as HubAddress, OTHER_VAULT as HubAddress, BRIDGED), EvmVaultTokenService.encodeDeposit(OTHER_VAULT as HubAddress, BASE_HUB as HubAddress, BRIDGED), withdraw(10n ** 18n, OTHER_VAULT), payout(10_000_000n)],
    ]) {
      const payload = encodeContractCalls(calls);
      expect(checkBridgeBuiltFor(builtBridge('base', EVM, payload, baseTxData(payload)), mine)).toMatch(/hub calls aren’t the ones/);
    }
    // The page's delivered amount must be the template's too.
    expect(checkBridgeBuiltFor({ ...builtBridge('base', EVM, baseToStellar, baseTxData(baseToStellar)), delivered: 10_000_001n }, mine)).toMatch(/hub calls aren’t the ones/);
  });

  it('compares addresses case-insensitively', () => {
    const fields = { chain: 'base', dstChain: 'stellar', amount: BRIDGED, delivered: 10_000_000n };
    expect(bridgeOwnerMismatch({ txFrom: EVM.toLowerCase(), txData: baseTxData(baseToStellar), payload: baseToStellar, ...fields }, { srcAddress: EVM, encodedDst: encodeAddress(ChainKeys.STELLAR_MAINNET, G).toUpperCase().replace('0X', '0x') })).toBeNull();
  });
});
