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
  /** Optional: your own Stellar mainnet Horizon. Defaults to https://horizon.stellar.org. */
  readonly VITE_STELLAR_HORIZON?: string;
  /** Optional: your own Stellar mainnet Soroban RPC. Defaults to https://rpc.ankr.com/stellar_soroban (Sodax's default). */
  readonly VITE_STELLAR_SOROBAN_RPC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
