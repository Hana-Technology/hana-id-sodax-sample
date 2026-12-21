// The page's real Sodax instance (src/sodax/sodax.ts), built offline: Sonic is configured with the page's own RPC, and
// no partner fee is set for swaps or bridges.
import { ChainKeys } from '@sodax/sdk';
import { describe, expect, it, vi } from 'vitest';
import { SONIC_MAINNET } from '../src/hana/config';
import { getSodax } from '../src/sodax/sodax';

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

describe('the page’s Sodax instance', () => {
  it('has no partner fee on swaps or bridges', async () => {
    const sodax = await getSodax();
    expect(sodax.swaps.partnerFee).toBeUndefined();
    // `swaps.partnerFee` and `bridge.partnerFee` in the Sodax options are what would set one.
    expect(sodax.config.bridgePartnerFee).toBeUndefined();
    expect(sodax.swaps.getPartnerFee(1_000_000n)).toBe(0n);
  });

  it('reads Sonic through the page’s RPC, chain 146', async () => {
    const sodax = await getSodax();
    const sonic = sodax.config.spokeChainConfig[ChainKeys.SONIC_MAINNET] as unknown as { rpcUrl: string; chain: { chainId: number } };
    expect(SONIC_MAINNET.id).toBe(146);
    expect(sonic.chain.chainId).toBe(146);
    expect(sonic.rpcUrl).toBe(SONIC_MAINNET.rpcUrl);
  });
});
