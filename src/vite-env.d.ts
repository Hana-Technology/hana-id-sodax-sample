/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Your app's publishable key from the Hana partner portal (pk_test_… on sandbox-dev). Public by design. */
  readonly VITE_HANA_PUBLISHABLE_KEY?: string;
  /** The Hana deployment, one of HANA_ENVIRONMENTS. Defaults to 'sandbox-dev' (NEAR testnet). */
  readonly VITE_HANA_ENVIRONMENT?: string;
  /** Optional: your own Base Sepolia RPC. Defaults to the public https://sepolia.base.org. */
  readonly VITE_BASE_SEPOLIA_RPC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
