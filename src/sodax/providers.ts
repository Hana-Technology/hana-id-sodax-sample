// Hana's Sodax adapters: `IEvmWalletProvider`s that sign through the user's Hana wallet. One provider per EVM chain,
// and each chain must be in createHana's `evm.chains` (src/hana/config.ts). docs/integration.md section 11.
import './polyfills';
import { createSodaxEvmProvider } from '@hana-id/sodax';
import type { HanaClient } from '@hana-id/web';
import type { IEvmWalletProvider } from '@sodax/sdk';
import { BASE_MAINNET, BASE_SEPOLIA } from '../hana/config';

/** Base mainnet: the chain Sodax swaps from. A pk_test_ key is refused here (4100 mainnet_not_allowed). */
export function baseMainnetProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_MAINNET.id, rpcUrl: BASE_MAINNET.rpcUrl });
}

/** Base Sepolia: the same adapter on a testnet, where a pk_test_ key signs and broadcasts for real. */
export function baseSepoliaProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_SEPOLIA.id, rpcUrl: BASE_SEPOLIA.rpcUrl });
}
