import { ARBITRUM_MAINNET, BASE_MAINNET, SOLANA_MAINNET, SONIC_MAINNET, STELLAR_PUBNET, SUI_MAINNET } from '../hana/config';
import type { DemoChain } from '../sodax/tokens';

/** Explorer links for mainnet: Basescan, Arbiscan, stellar.expert, Solscan, Suiscan, and SonicScan for Sonic (Sodax's hub). */
export function txUrl(chain: DemoChain, hash: string): string {
  switch (chain) {
    case 'base':
      return `${BASE_MAINNET.explorer}/tx/${hash}`;
    case 'arbitrum':
      return `${ARBITRUM_MAINNET.explorer}/tx/${hash}`;
    case 'stellar':
      return `${STELLAR_PUBNET.explorer}/tx/${hash}`;
    case 'solana':
      return `${SOLANA_MAINNET.explorer}/tx/${hash}`;
    case 'sui':
      return `${SUI_MAINNET.explorer}/tx/${hash}`;
    case 'sonic':
      return `${SONIC_MAINNET.explorer}/tx/${hash}`;
  }
}

export function accountUrl(chain: DemoChain, address: string): string {
  switch (chain) {
    case 'base':
      return `${BASE_MAINNET.explorer}/address/${address}`;
    case 'arbitrum':
      return `${ARBITRUM_MAINNET.explorer}/address/${address}`;
    case 'stellar':
      return `${STELLAR_PUBNET.explorer}/account/${address}`;
    case 'solana':
      return `${SOLANA_MAINNET.explorer}/account/${address}`;
    case 'sui':
      return `${SUI_MAINNET.explorer}/account/${address}`;
    case 'sonic':
      return `${SONIC_MAINNET.explorer}/address/${address}`;
  }
}

export const EXPLORER_NAMES = { base: 'Basescan', arbitrum: 'Arbiscan', stellar: 'stellar.expert', solana: 'Solscan', sui: 'Suiscan', sonic: 'SonicScan' } as const;
