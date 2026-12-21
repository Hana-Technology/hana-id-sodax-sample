import { BASE_MAINNET, SOLANA_MAINNET, SONIC, STELLAR_PUBNET, SUI_MAINNET } from '../hana/config';
import type { DemoChain } from '../tokens';

/** Explorer links for mainnet: Basescan, stellar.expert, Solscan, Suiscan, and Sonicscan for Sodax's hub. */
export function txUrl(chain: DemoChain | 'sonic', hash: string): string {
  switch (chain) {
    case 'base':
      return `${BASE_MAINNET.explorer}/tx/${hash}`;
    case 'stellar':
      return `${STELLAR_PUBNET.explorer}/tx/${hash}`;
    case 'solana':
      return `${SOLANA_MAINNET.explorer}/tx/${hash}`;
    case 'sui':
      return `${SUI_MAINNET.explorer}/tx/${hash}`;
    case 'sonic':
      return `${SONIC.explorer}/tx/${hash}`;
  }
}

export function accountUrl(chain: DemoChain, address: string): string {
  switch (chain) {
    case 'base':
      return `${BASE_MAINNET.explorer}/address/${address}`;
    case 'stellar':
      return `${STELLAR_PUBNET.explorer}/account/${address}`;
    case 'solana':
      return `${SOLANA_MAINNET.explorer}/account/${address}`;
    case 'sui':
      return `${SUI_MAINNET.explorer}/account/${address}`;
  }
}

export const EXPLORER_NAMES = { base: 'Basescan', stellar: 'stellar.expert', solana: 'Solscan', sui: 'Suiscan', sonic: 'Sonicscan' } as const;
