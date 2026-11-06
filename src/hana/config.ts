// Everything Hana needs to start, in one place: the publishable key and environment from .env.local, and the chains
// this app signs on. See docs/integration.md section 3 ("Create the client").
import { HANA_ENVIRONMENTS, type HanaConfig } from '@hana-id/web';

export const BASE_SEPOLIA = {
  id: 84532,
  name: 'Base Sepolia',
  rpcUrl: import.meta.env.VITE_BASE_SEPOLIA_RPC || 'https://sepolia.base.org',
  explorer: 'https://sepolia.basescan.org',
} as const;

// Base mainnet is here only for the Sodax step: Sodax runs on mainnet, and Hana's Sodax adapter must be bound to a chain
// listed in `evm.chains`. A test key (pk_test_…) never signs on it: Hana refuses with 4100 'mainnet_not_allowed'.
export const BASE_MAINNET = {
  id: 8453,
  name: 'Base',
  rpcUrl: 'https://mainnet.base.org',
  explorer: 'https://basescan.org',
} as const;

export const STELLAR_TESTNET = {
  networkPassphrase: 'Test SDF Network ; September 2015',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  explorer: 'https://stellar.expert/explorer/testnet',
} as const;

export type ConfigProblem = { kind: 'missing_key' } | { kind: 'bad_key' } | { kind: 'unknown_env'; env: string };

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
      ],
      defaultChainId: BASE_SEPOLIA.id,
    },
    stellar: { networkPassphrase: STELLAR_TESTNET.networkPassphrase },
  };
  let problem: ConfigProblem | null = null;
  if (!publishableKey || publishableKey === 'pk_test_replace_me') problem = { kind: 'missing_key' };
  else if (!/^pk_(test|live)_[A-Za-z0-9]+$/.test(publishableKey)) problem = { kind: 'bad_key' };
  else if (!(HANA_ENVIRONMENTS as readonly string[]).includes(environment)) problem = { kind: 'unknown_env', env: environment };
  return { hana, problem };
}

export const appConfig = buildConfig(import.meta.env);
