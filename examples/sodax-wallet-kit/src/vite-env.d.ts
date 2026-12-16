/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HANA_ENV?: string;
  /** `on` once Journear has switched Solana on for the environment (Solana devnet; src/widget/testnets.ts). */
  readonly VITE_JOURNEAR_SOLANA?: string;
  /** `on` once Journear has switched Sui on for the environment (Sui testnet). */
  readonly VITE_JOURNEAR_SUI?: string;
  /** Optional: another Solana devnet RPC (its URL must contain "devnet"). */
  readonly VITE_SOLANA_DEVNET_RPC?: string;
  /** Optional: another Sui testnet gRPC-Web node. */
  readonly VITE_SUI_TESTNET_GRPC?: string;
}

/** Journear Passport's web addresses for VITE_HANA_ENV, from the SDK's environment list (vite.config.ts). */
declare const __JOURNEAR_ORIGINS__: string[];
