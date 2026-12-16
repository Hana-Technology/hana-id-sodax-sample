// Solana devnet and Sui testnet in the stand-in widget: off unless `.env.local` turns them on (`VITE_JOURNEAR_SOLANA=on`,
// `VITE_JOURNEAR_SUI=on`), which a partner does once Journear has told them the chain is on for their environment.
// Off, the widget is the EVM and Stellar one it always was: the kit mounts no Solana or Sui slot and nothing of either
// is loaded.
//
// Journear Passport signs these two chains on their test networks only, so the kit's Solana and Sui slots point at them
// here (Sodax's own widget runs on mainnet, where Journear doesn't sign for Solana or Sui yet).
import { ChainKeys } from '@sodax/types';
import type { SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import type { JournearChains } from '../journear/index.tsx';

export const SOLANA_ON = import.meta.env.VITE_JOURNEAR_SOLANA === 'on';
export const SUI_ON = import.meta.env.VITE_JOURNEAR_SUI === 'on';

/** Solana devnet's public RPC. The wallet adapter reads the network from this URL, so it must contain "devnet". */
export const SOLANA_DEVNET_RPC = import.meta.env.VITE_SOLANA_DEVNET_RPC || 'https://api.devnet.solana.com';
/** Sui testnet's public gRPC-Web node: the kit's Sui client and Journear Passport's Sui wallet both use it. */
export const SUI_TESTNET_GRPC = import.meta.env.VITE_SUI_TESTNET_GRPC || 'https://fullnode.testnet.sui.io:443';

/** The kit's Solana and Sui slots, where on. The kit has one Solana and one Sui key (mainnet's): its URL picks the network. */
export const testnetSlots: Pick<SodaxWalletConfig, 'SOLANA' | 'SUI'> = {
  ...(SOLANA_ON ? { SOLANA: { chains: { [ChainKeys.SOLANA_MAINNET]: { rpcUrl: SOLANA_DEVNET_RPC } } } } : {}),
  ...(SUI_ON ? { SUI: { network: 'testnet' as const, chains: { [ChainKeys.SUI_MAINNET]: { grpcUrl: SUI_TESTNET_GRPC } } } } : {}),
};

/** What the add-on lists Journear Passport on, beyond EVM and Stellar. */
export const journearChains: JournearChains = {
  ...(SOLANA_ON ? { solana: { network: 'devnet' as const } } : {}),
  ...(SUI_ON ? { sui: { network: 'testnet' as const, grpcUrl: SUI_TESTNET_GRPC } } : {}),
};

/** The kit's chain types, as the widget names them. */
export const CHAIN_NAME: Record<string, string> = { EVM: 'EVM', STELLAR: 'Stellar', SOLANA: 'Solana', SUI: 'Sui' };
