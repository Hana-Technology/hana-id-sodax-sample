import { ChainKeys, encodeAddress } from '@sodax/sdk';
import { describe, expect, it } from 'vitest';
import { checkBuiltFor, type BuiltSwap } from '../src/sodax/swap';
import { ownerMismatch } from '../src/swap/owner';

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
