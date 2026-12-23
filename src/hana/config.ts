// Everything Hana needs to start, in one place: the publishable key and environment from .env.local, and the chains
// this app signs on. See docs/integration.md section 3 ("Create the client").
import { isPublishableKey } from '@hana-id/core';
import { HANA_ENVIRONMENTS, type HanaConfig } from '@hana-id/web';

export const BASE_SEPOLIA = {
  id: 84532,
  name: 'Base Sepolia',
  rpcUrl: import.meta.env.VITE_BASE_SEPOLIA_RPC || 'https://sepolia.base.org',
  explorer: 'https://sepolia.basescan.org',
  /** Free test ETH. */
  faucet: 'https://docs.base.org/base-chain/tools/network-faucets',
} as const;

// Base mainnet is here for the Sodax steps: Sodax runs on mainnet, and Hana's Sodax adapter must be bound to a chain
// listed in `evm.chains`. A test key (pk_test_…) doesn't sign on it (4100 'mainnet_not_allowed') unless Hana turns on
// its sandbox "mainnet demo" for the app: `hana.mainnetDemo.evmChains` then lists 8453 (docs/swaps.md "The mainnet demo").
export const BASE_MAINNET = {
  id: 8453,
  name: 'Base',
  rpcUrl: import.meta.env.VITE_BASE_RPC || 'https://mainnet.base.org',
  explorer: 'https://basescan.org',
} as const;

// Arbitrum One (42161), for the Sodax steps as Base: Journear's demo signs on it as on Base, and only when
// `hana.mainnetDemo.evmChains` lists 42161, which Journear tells SDK 0.9.0 and later only (this page is on 0.10.2); if it
// doesn't, Arbitrum can't be picked on the swap page. Offchain Labs' public RPC: the one Sodax's
// own config uses, and the one Journear's approval window reads Arbitrum balances from.
export const ARBITRUM_MAINNET = {
  id: 42161,
  name: 'Arbitrum',
  rpcUrl: import.meta.env.VITE_ARBITRUM_RPC || 'https://arb1.arbitrum.io/rpc',
  explorer: 'https://arbiscan.io',
} as const;

// Stellar mainnet ("pubnet"), where Sodax's Stellar spoke lives. Hana's Sodax Stellar provider signs for it by passing
// this passphrase on each call; createHana's own `stellar` network stays the testnet (the Sign page uses it).
// The Soroban RPC default is the one Sodax's own config uses.
export const STELLAR_PUBNET = {
  name: 'Stellar',
  networkPassphrase: 'Public Global Stellar Network ; September 2015',
  horizonUrl: import.meta.env.VITE_STELLAR_HORIZON || 'https://horizon.stellar.org',
  sorobanRpcUrl: import.meta.env.VITE_STELLAR_SOROBAN_RPC || 'https://rpc.ankr.com/stellar_soroban',
  explorer: 'https://stellar.expert/explorer/public',
} as const;

// Solana mainnet, read for balances (src/balances/solana.ts). PublicNode's public RPC, as Journear's own Solana mainnet
// reads use (D1173). It refuses indexed calls without a personal token, so the reader asks for accounts directly.
export const SOLANA_MAINNET = {
  name: 'Solana',
  rpcUrl: import.meta.env.VITE_SOLANA_RPC || 'https://solana-rpc.publicnode.com',
  explorer: 'https://solscan.io',
} as const;

// Sui mainnet, read for balances (src/balances/sui.ts). Mysten's public GraphQL service: its public full nodes no longer
// answer JSON-RPC.
export const SUI_MAINNET = {
  name: 'Sui',
  graphqlUrl: import.meta.env.VITE_SUI_GRAPHQL || 'https://graphql.mainnet.sui.io/graphql',
  explorer: 'https://suiscan.xyz/mainnet',
} as const;

// Sonic mainnet (146): Sodax's hub chain, where every cross-chain swap is registered and solved, and since S6 a network
// the swap form pays from and delivers to (S, wS, USDC, USDT, WETH). Sonic Labs' public RPC, the one Sodax's own config
// uses. Like Base, it must be in `evm.chains` for Hana's Sodax adapter to bind to it, and a test key signs on it only
// when `hana.mainnetDemo.evmChains` names 146 (an SDK older than 0.10.0 is never told about Sonic). Sonic charges 10% of
// the gas a transaction leaves unused, so nothing here sets or pads a gas limit: the SDK fills it from eth_estimateGas.
export const SONIC_MAINNET = {
  id: 146,
  name: 'Sonic',
  rpcUrl: import.meta.env.VITE_SONIC_RPC || 'https://rpc.soniclabs.com',
  explorer: 'https://sonicscan.org',
} as const;

/** The hub, for links to Sodax's own transactions there (the same chain as SONIC_MAINNET). */
export const SONIC = SONIC_MAINNET;

export const STELLAR_TESTNET = {
  networkPassphrase: 'Test SDF Network ; September 2015',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  explorer: 'https://stellar.expert/explorer/testnet',
} as const;

/** What the NEAR step needs: testnet's RPCs (the page reads the user's key and the guestbook) and the guestbook. */
export interface NearTestnetConfig {
  /** NEAR testnet JSON-RPC endpoints, tried in order. */
  rpcUrls: string[];
  /**
   * The guestbook contract Hana's relayer pays for on sandbox-dev (the relayer only pays for calls to the contracts
   * Hana allowlists), or null when the configured value isn't a `.testnet` account: the step then writes nothing.
   */
  guestbook: string | null;
  explorer: string;
}

const NEAR_ACCOUNT = /^(?=.{2,64}$)(?:[a-z\d]+[-_])*[a-z\d]+(?:\.(?:[a-z\d]+[-_])*[a-z\d]+)*$/;

/**
 * NEAR testnet, from the Vite env. Only testnet: a test app's Hana signs NEAR testnet only (4100
 * `mainnet_not_allowed`), and the guestbook must be a `.testnet` account. Pure, so it is unit-tested.
 */
export function nearTestnetConfig(env: Pick<ImportMetaEnv, 'VITE_NEAR_RPC' | 'VITE_NEAR_GUESTBOOK'>): NearTestnetConfig {
  const rpc = env.VITE_NEAR_RPC?.trim() || 'https://test.rpc.fastnear.com';
  const fallback = 'https://rpc.testnet.near.org';
  const guestbook = env.VITE_NEAR_GUESTBOOK?.trim() || 'hana-id-guestbook-dev1.testnet';
  return {
    rpcUrls: rpc === fallback ? [rpc] : [rpc, fallback],
    guestbook: NEAR_ACCOUNT.test(guestbook) && guestbook.endsWith('.testnet') ? guestbook : null,
    explorer: 'https://testnet.nearblocks.io',
  };
}

export const NEAR_TESTNET = nearTestnetConfig(import.meta.env);

export type ConfigProblem ={ kind: 'missing_key' } | { kind: 'bad_key' } | { kind: 'unknown_env'; env: string };

export interface AppConfig {
  hana: HanaConfig;
  problem: ConfigProblem | null;
}

/** Builds the createHana / HanaProvider config from the Vite env. Pure, so it is unit-tested. */
export function buildConfig(env: Pick<ImportMetaEnv, 'VITE_HANA_PUBLISHABLE_KEY' | 'VITE_HANA_ENVIRONMENT'>): AppConfig {
  const publishableKey = (env.VITE_HANA_PUBLISHABLE_KEY ?? '').trim();
  const environment = (env.VITE_HANA_ENVIRONMENT ?? '').trim() || 'sandbox-dev';
  const hana: HanaConfig = {
    publishableKey,
    environment,
    evm: {
      chains: [
        { id: BASE_SEPOLIA.id, rpcUrl: BASE_SEPOLIA.rpcUrl },
        { id: BASE_MAINNET.id, rpcUrl: BASE_MAINNET.rpcUrl },
        { id: ARBITRUM_MAINNET.id, rpcUrl: ARBITRUM_MAINNET.rpcUrl },
        { id: SONIC_MAINNET.id, rpcUrl: SONIC_MAINNET.rpcUrl },
      ],
      defaultChainId: BASE_SEPOLIA.id,
    },
    stellar: { networkPassphrase: STELLAR_TESTNET.networkPassphrase },
    // SDK 0.7.0 says "Signing in…" and "Signed in." to screen readers by itself; this page's session chip
    // (src/journear/StatusChip.tsx, role="status") already says it, so the SDK's is off: one status, not two.
    announce: false,
    // A returning user's addresses while the sign-in still runs, for reading only (src/balances/WalletPeek.tsx). Without
    // Journear's switch for the app nothing arrives early, and the page works the same.
    unconfirmedAddresses: 'read-only',
  };
  let problem: ConfigProblem | null = null;
  if (!publishableKey || publishableKey === 'pk_test_replace_me') problem = { kind: 'missing_key' };
  // The SDK's own rule (pk_test_ or pk_live_, then 16 to 64 base58 characters), so a mistyped key gets this page's
  // setup screen rather than the SDK's start-up error.
  else if (!isPublishableKey(publishableKey)) problem = { kind: 'bad_key' };
  else if (!(HANA_ENVIRONMENTS as readonly string[]).includes(environment)) problem = { kind: 'unknown_env', env: environment };
  return { hana, problem };
}

export const appConfig = buildConfig(import.meta.env);
