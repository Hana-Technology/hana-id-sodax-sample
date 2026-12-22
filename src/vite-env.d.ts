/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Your app's publishable key from the Hana partner portal (pk_test_… on sandbox-dev). Public by design. */
  readonly VITE_HANA_PUBLISHABLE_KEY?: string;
  /** The Hana deployment, one of HANA_ENVIRONMENTS. Defaults to 'sandbox-dev' (NEAR testnet). */
  readonly VITE_HANA_ENVIRONMENT?: string;
  /** Optional: your own Base Sepolia RPC. Defaults to the public https://sepolia.base.org. */
  readonly VITE_BASE_SEPOLIA_RPC?: string;
  /** Optional: your own Base mainnet RPC (balances, Sodax, Hana's Base provider). Defaults to https://mainnet.base.org. */
  readonly VITE_BASE_RPC?: string;
  /** Optional: your own Arbitrum One RPC (balances, Sodax, Hana's Arbitrum provider). Defaults to https://arb1.arbitrum.io/rpc. */
  readonly VITE_ARBITRUM_RPC?: string;
  /** Optional: your own Sonic mainnet RPC (balances, Sodax, Hana's Sonic provider). Defaults to https://rpc.soniclabs.com. */
  readonly VITE_SONIC_RPC?: string;
  /** Optional: your own Stellar mainnet Horizon. Defaults to https://horizon.stellar.org. */
  readonly VITE_STELLAR_HORIZON?: string;
  /** Optional: your own Stellar mainnet Soroban RPC. Defaults to https://rpc.ankr.com/stellar_soroban (Sodax's default). */
  readonly VITE_STELLAR_SOROBAN_RPC?: string;
  /** Optional: your own Solana mainnet RPC (balances). Defaults to https://solana-rpc.publicnode.com. */
  readonly VITE_SOLANA_RPC?: string;
  /** Optional: your own Sui mainnet GraphQL service (balances). Defaults to https://graphql.mainnet.sui.io/graphql. */
  readonly VITE_SUI_GRAPHQL?: string;
  /** Optional: your own NEAR testnet RPC. Defaults to https://test.rpc.fastnear.com, with https://rpc.testnet.near.org as fallback. */
  readonly VITE_NEAR_RPC?: string;
  /** Optional: the NEAR testnet guestbook the NEAR step writes to. Defaults to Hana's on sandbox-dev. */
  readonly VITE_NEAR_GUESTBOOK?: string;
  /** Whether the sample backend answers at /api (`true` or `false`). Defaults to on in dev, off in a production build. */
  readonly VITE_HAS_BACKEND?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
