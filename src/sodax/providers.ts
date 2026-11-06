// Hana's Sodax adapters: an `IEvmWalletProvider` per EVM chain and an `IStellarWalletProvider`, all signing through the
// user's Hana wallet. Each EVM chain must be in createHana's `evm.chains` (src/hana/config.ts). docs/integration.md
// section 11.
import './polyfills';
import { createSodaxEvmProvider, createSodaxStellarProvider, type SodaxStellarProvider } from '@hana-id/sodax';
import type { HanaClient } from '@hana-id/web';
import type { IEvmWalletProvider } from '@sodax/sdk';
import { BASE_MAINNET, BASE_SEPOLIA, STELLAR_PUBNET } from '../hana/config';

/** Base mainnet: the EVM side of the swap. A pk_test_ key is refused here (4100 mainnet_not_allowed). */
export function baseMainnetProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_MAINNET.id, rpcUrl: BASE_MAINNET.rpcUrl });
}

/**
 * Stellar mainnet: the Stellar side of the swap, and trustlines. It passes the pubnet passphrase on every signature,
 * so it signs for mainnet although createHana's own `stellar` network is the testnet. Hana refuses mainnet signatures
 * for a pk_test_ key (4100 mainnet_not_allowed) unless the app has the demo exception.
 */
export function stellarMainnetProvider(hana: HanaClient): SodaxStellarProvider {
  return createSodaxStellarProvider(hana, {
    networkPassphrase: STELLAR_PUBNET.networkPassphrase,
    horizonUrl: STELLAR_PUBNET.horizonUrl,
    sorobanRpcUrl: STELLAR_PUBNET.sorobanRpcUrl,
  });
}

/** Base Sepolia: the same adapter on a testnet, where a pk_test_ key signs and broadcasts for real. */
export function baseSepoliaProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_SEPOLIA.id, rpcUrl: BASE_SEPOLIA.rpcUrl });
}
