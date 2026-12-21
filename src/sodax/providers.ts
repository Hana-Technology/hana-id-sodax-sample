// Hana's Sodax adapters: an `IEvmWalletProvider` per EVM chain and an `IStellarWalletProvider`, all signing through the
// user's Hana wallet. Each EVM chain must be in createHana's `evm.chains` (src/hana/config.ts). docs/integration.md
// section 11; the mainnet rules for a test key are section 12.
//
// A test key (pk_test_…) signs on mainnet only under Hana's sandbox mainnet demo, which Hana turns on per app:
// `hana.mainnetDemo` then names the networks (Base 8453, Arbitrum 42161 from SDK 0.9.0, Stellar's public network) and the per-transaction cap. With
// it, the SDK lets Base through to the vault and the vault values each request against the cap; without it, every
// mainnet signature is refused before any window (4100 `mainnet_not_allowed`). src/ui/MainnetNotices.tsx explains
// each refusal.
import './polyfills';
import { createSodaxEvmProvider, createSodaxStellarProvider, type SodaxStellarProvider } from '@hana-id/sodax';
import type { HanaClient } from '@hana-id/web';
import type { IEvmWalletProvider } from '@sodax/sdk';
import { ARBITRUM_MAINNET, BASE_MAINNET, BASE_SEPOLIA, SONIC_MAINNET, STELLAR_PUBNET } from '../hana/config';

/**
 * Base mainnet: the EVM side of the swap, and USDC / EURC approvals. The adapter switches `hana.ethereum` to 8453
 * first, which a test key may do only when 8453 is in `hana.mainnetDemo.evmChains`.
 */
export function baseMainnetProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_MAINNET.id, rpcUrl: BASE_MAINNET.rpcUrl });
}

/**
 * Arbitrum One (42161): as Base, the EVM side of swaps and bridges that start there, and USDC approvals. A test key may
 * switch to it only when 42161 is in `hana.mainnetDemo.evmChains` (SDK 0.9.0 and later).
 */
export function arbitrumMainnetProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: ARBITRUM_MAINNET.id, rpcUrl: ARBITRUM_MAINNET.rpcUrl });
}

/**
 * Sonic mainnet (146): swaps and bridges that start on Sonic, and their approvals. Like Base, a test key may switch to it
 * only when 146 is in `hana.mainnetDemo.evmChains` (SDK 0.10.0 and later; Journear's demo, once it signs there). The
 * adapter sends Sodax's transaction with no gas limit, so `hana.ethereum` fills it from eth_estimateGas, unpadded.
 */
export function sonicMainnetProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: SONIC_MAINNET.id, rpcUrl: SONIC_MAINNET.rpcUrl });
}

/**
 * Stellar mainnet: the Stellar side of the swap, and trustlines. It passes the pubnet passphrase on every signature,
 * and that passphrase wins: Hana's window shows it, while `hana.stellar.getNetwork()` keeps reporting createHana's own
 * network (the testnet, for the Sign page). Hana signs it for a test key only under the mainnet demo.
 */
export function stellarMainnetProvider(hana: HanaClient): SodaxStellarProvider {
  return createSodaxStellarProvider(hana, {
    networkPassphrase: STELLAR_PUBNET.networkPassphrase,
    horizonUrl: STELLAR_PUBNET.horizonUrl,
    sorobanRpcUrl: STELLAR_PUBNET.sorobanRpcUrl,
  });
}

/** Base Sepolia: the same adapter on a testnet, where any pk_test_ key signs and broadcasts for real. */
export function baseSepoliaProvider(hana: HanaClient): IEvmWalletProvider {
  return createSodaxEvmProvider(hana, { chainId: BASE_SEPOLIA.id, rpcUrl: BASE_SEPOLIA.rpcUrl });
}
