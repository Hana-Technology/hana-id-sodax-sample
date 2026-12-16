// Journear Passport in the kit's Solana and Sui wallet lists, part of the add-on (`index.tsx` calls it once the wallet
// has started). Sodax's kit fills both lists from the Wallet Standard (Solana: `@solana/wallet-adapter-react`; Sui:
// `@mysten/dapp-kit-react`), so nothing in the kit changes: Journear Passport's Sodax add-on registers the wallet with
// the page (`@hana-id/sodax/solana`, `@hana-id/sodax/sui`), and `unregister()` takes it out of every list again.
//
// Only where Journear has told you Solana or Sui is on for your environment, and on its test networks only: Solana
// devnet and Sui testnet. Journear signs a plain send or a token send there; anything else, every Sodax swap, deposit
// or message on these chains among them, is refused (the add-on's README, "Solana and Sui").
//
// Each entry is its own on-demand import, so a page with neither chain configured downloads neither.

/** The Solana and Sui wallets to list: leave one out to list none on that chain. */
export type JournearChains = {
  /** Solana devnet. Needs a kit Solana RPC URL that contains "devnet" (the wallet adapter reads the network from it). */
  solana?: { network: 'devnet' };
  /** Sui testnet: `grpcUrl` is the app's Sui testnet node (as in the kit's `SUI.chains`). Needs `@mysten/sui` 2.x. */
  sui?: { network: 'testnet'; grpcUrl: string };
};

/** What the two `register…` functions take: the client from `createHana`. */
type Client = Parameters<typeof import('@hana-id/sodax/solana').registerSodaxSolanaWallet>[0] &
  Parameters<typeof import('@hana-id/sodax/sui').registerSodaxSuiWallet>[0];

/**
 * Lists Journear Passport on the chains in `chains` and resolves `unlist`, which takes it out of those lists again
 * (it then refuses every request, even one whose window was open). `stopped()` is checked after the imports: once
 * true, nothing is listed. A chain that can't be listed is reported to `onError` and leaves the other one as it is.
 */
export async function listOnSolanaAndSui(
  client: Client,
  chains: JournearChains,
  stopped: () => boolean,
  onError: (chain: 'Solana' | 'Sui', error: unknown) => void,
): Promise<() => void> {
  const [solana, sui] = await Promise.all([
    chains.solana ? import('@hana-id/sodax/solana').catch(e => (onError('Solana', e), undefined)) : undefined,
    chains.sui ? import('@hana-id/sodax/sui').catch(e => (onError('Sui', e), undefined)) : undefined,
  ]);
  const unregisters: Array<() => void> = [];
  if (stopped()) return () => {};
  if (solana && chains.solana) {
    try {
      unregisters.push(solana.registerSodaxSolanaWallet(client, { network: chains.solana.network }).unregister);
    } catch (e) {
      onError('Solana', e);
    }
  }
  if (sui && chains.sui) {
    try {
      unregisters.push(sui.registerSodaxSuiWallet(client, { network: chains.sui.network, grpcUrl: chains.sui.grpcUrl }).unregister);
    } catch (e) {
      onError('Sui', e);
    }
  }
  return () => {
    for (const unregister of unregisters.splice(0)) unregister();
  };
}
