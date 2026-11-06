import { BASE_MAINNET, SONIC, STELLAR_PUBNET } from '../hana/config';
import type { DemoChain } from '../tokens';

/** Explorer links for mainnet: Basescan, stellar.expert, and Sonicscan for Sodax's hub. */
export const txUrl = (chain: DemoChain | 'sonic', hash: string) =>
  chain === 'base' ? `${BASE_MAINNET.explorer}/tx/${hash}` : chain === 'stellar' ? `${STELLAR_PUBNET.explorer}/tx/${hash}` : `${SONIC.explorer}/tx/${hash}`;

export const accountUrl = (chain: DemoChain, address: string) =>
  chain === 'base' ? `${BASE_MAINNET.explorer}/address/${address}` : `${STELLAR_PUBNET.explorer}/account/${address}`;

export const EXPLORER_NAMES = { base: 'Basescan', stellar: 'stellar.expert', sonic: 'Sonicscan' } as const;
