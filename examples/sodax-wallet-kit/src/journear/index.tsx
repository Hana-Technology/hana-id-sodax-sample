// What Sodax's wallet kit would ship as `@sodax/wallet-sdk-react/journear`: Journear Passport (sign-in with Google or
// email) as one more wallet, switched on per partner. Shaped like the kit's optional Privy add-on
// (`@sodax/wallet-sdk-react/privy`): a subpath of its own, the only entry that loads Journear Passport's SDK, which is
// an optional peer dependency (`@hana-id/web`). A partner that never turns it on downloads none of it.
//
// It depends on the Stellar change proposed to Sodax's kit (`addStellarWalletModules` / `removeStellarWalletModules`
// from `@sodax/wallet-sdk-react/xchains/stellar`). EVM needs nothing new: the wallet announces itself (EIP-6963) and
// the kit's wagmi lists it, also when it arrives after mount.
import { useEffect, useRef } from 'react';
import { useConfig } from 'wagmi';
import { disconnect } from 'wagmi/actions';
import { useXConnection, useXConnectors } from '@sodax/wallet-sdk-react';
import { addStellarWalletModules, removeStellarWalletModules } from '@sodax/wallet-sdk-react/xchains/stellar';

/** The per-partner setting, as the partner configuration service returns it. */
export type JournearPassportSetting = {
  /** The partner's switch. */
  socialLogin: boolean;
  /** The partner's Journear Passport publishable key (`pk_test_…` or `pk_live_…`). Public: it only works on the
   * partner's registered web addresses. */
  publishableKey: string;
};

export type JournearPassportProps = {
  /** The partner's setting; `undefined` while it is still loading (nothing is loaded meanwhile). */
  setting: JournearPassportSetting | undefined;
  /** Journear Passport's environment: `'sandbox-dev'` for test keys. */
  environment: string;
  /** The EVM chains the wallet offers (id and an RPC URL), as in `createHana({ evm })`. */
  evmChains: ReadonlyArray<{ id: number; rpcUrl: string }>;
  /** The Stellar network passphrase the wallet signs for by default. */
  stellarNetworkPassphrase: string;
  /** Called when the wallet can't start (for example the page's address isn't registered for the key). */
  onError?: (error: unknown) => void;
  /** Called when the switch is off and the kit still remembered a (Stellar) connection to this wallet from an earlier
   * visit, which this component then cleared. */
  onRememberedConnectionEnded?: () => void;
};

/** The Stellar connector id of the wallet in this kit: an id without "hana", which the kit's brand calls for Hana
 * Wallet (a different product, the browser extension) would otherwise catch. */
export const JOURNEAR_PASSPORT_STELLAR_ID = 'journear-passport';

// The only place Journear Passport's SDK is imported: a dynamic import, so bundlers put it in its own chunk.
const importSdk = () => Promise.all([import('@hana-id/web'), import('@hana-id/web/stellar-wallets-kit')]);
type Sdk = Awaited<ReturnType<typeof importSdk>>;
type HanaClient = ReturnType<Sdk[0]['createHana']>;
type WagmiConfig = ReturnType<typeof useConfig>;

function createClient([{ createHana }, swk]: Sdk, props: JournearPassportProps, publishableKey: string) {
  const [firstChain] = props.evmChains;
  const client = createHana({
    publishableKey,
    environment: props.environment,
    ...(firstChain
      ? { evm: { chains: props.evmChains.map(c => ({ id: c.id, rpcUrl: c.rpcUrl })), defaultChainId: firstChain.id } }
      : {}),
    stellar: { networkPassphrase: props.stellarNetworkPassphrase },
  });
  return { client, stellarModule: new swk.HanaIdModule(client, { productId: swk.JOURNEAR_PASSPORT_MODULE_ID }) };
}

// Starts and stops take turns, so a quick off-on (or React StrictMode's mount-unmount-mount) never runs a teardown
// and the next start at the same time.
let queue: Promise<unknown> = Promise.resolve();
function inTurn(task: () => Promise<void> | void): Promise<void> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Render once inside `SodaxWalletProvider` (with the EVM slot mounted). While `setting.socialLogin` is on, Journear
 * Passport is in the EVM and Stellar wallet lists; when it turns off (or the component unmounts) it leaves both lists,
 * a connection to it ends, and its hidden frame is removed. The user stays signed in to Journear Passport on this
 * device for this partner (as after closing the tab): signing out is the user's choice, and the partner's switch in
 * Sodax's portal suspends the partner's app on Journear's side, which ends its sign-ins there.
 */
export function JournearPassport(props: JournearPassportProps): null {
  const wagmiConfig = useConfig();
  const propsRef = useRef(props);
  propsRef.current = props;
  const on = props.setting?.socialLogin === true && props.setting.publishableKey !== '';
  const key = on ? props.setting?.publishableKey : undefined;

  useEffect(() => {
    if (!key) return;
    let stopped = false;
    let wallet: ReturnType<typeof createClient> | undefined;

    inTurn(async () => {
      if (stopped) return; // StrictMode's first mount, or off before its turn: nothing is loaded.
      const sdk = await importSdk();
      if (stopped) return; // Off while the SDK downloaded: nothing was created.
      wallet = createClient(sdk, propsRef.current, key); // EVM: it announces itself now.
    })
      // Stellar: the kit gives a wallet 500 ms to say it is available, so add it once the hidden frame is up.
      .then(() => wallet?.client.ready)
      .then(() => inTurn(() => (stopped || !wallet ? undefined : addStellarWalletModules([wallet.stellarModule]))))
      .catch(error => {
        if (stopped) return;
        propsRef.current.onError?.(error);
        void inTurn(() => teardown(wagmiConfig, wallet?.client)); // A wallet that can't start leaves the lists.
      });

    return () => {
      stopped = true;
      void inTurn(() => teardown(wagmiConfig, wallet?.client));
    };
  }, [key, wagmiConfig]);

  // A visit where the switch is off (the setting has loaded: `undefined` is "still loading" and changes nothing), but
  // the kit still remembers a Stellar connection to this wallet from an earlier visit. Nothing could sign for it, so
  // forget it, without loading the SDK: `removeStellarWalletModules` also clears a stored connection to a wallet that
  // isn't registered. (While the wallet is still listed, turning off is the teardown's job.) EVM needs nothing here:
  // wagmi finds no connector for the stored connection, and the kit then clears its own.
  const loadedOff = props.setting !== undefined && !on;
  const stellar = useXConnection({ xChainType: 'STELLAR' });
  const listed = useXConnectors({ xChainType: 'STELLAR' }).some(c => c.id === JOURNEAR_PASSPORT_STELLAR_ID);
  const remembered = loadedOff && !listed && stellar?.xConnectorId === JOURNEAR_PASSPORT_STELLAR_ID;
  const clearing = useRef(false);
  useEffect(() => {
    if (!remembered || clearing.current) return; // Once, also under StrictMode's second mount.
    clearing.current = true;
    void inTurn(() => {
      const refreshed = removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]); // Clears it at once.
      propsRef.current.onRememberedConnectionEnded?.();
      return refreshed; // The Stellar list's refresh.
    }).finally(() => (clearing.current = false));
  }, [remembered]);

  return null;
}

async function teardown(config: WagmiConfig, client: HanaClient | undefined): Promise<void> {
  if (!client) return;
  await removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]); // Also ends a Stellar connection to it.
  const ours = await connectorsOf(config, client.ethereum);
  for (const { connector } of config.state.connections.values()) {
    if (ours.includes(connector)) await disconnect(config, { connector }).catch(() => undefined);
  }
  client.destroy(); // Removes the hidden frame and its listeners; it stops answering EIP-6963 requests.
  forgetEvmWallet(config, ours);
}

const connectorsOf = async (config: WagmiConfig, provider: unknown) => {
  const found = await Promise.all(config.connectors.map(async c => ((await c.getProvider().catch(() => undefined)) === provider ? c : undefined)));
  return found.filter(c => c !== undefined);
};

type WagmiInternal = {
  mipd?: { reset(): void };
  connectors: { setState(f: (list: readonly unknown[]) => unknown[]): void };
};

/**
 * Takes the wallet out of the kit's wagmi. EIP-6963 has no "gone" event, so wagmi keeps every wallet that ever
 * announced itself, twice over: its EIP-6963 store keeps each announcement (by uuid, and Journear Passport's SDK
 * announces with a new uuid per client), and its connector list keeps each connector. Clearing only the list left the
 * old announcement in the store, which came back next to the new one when the switch turned on again: the wallet was
 * listed twice. The store has no "remove one", so `reset()` empties it and asks the page's wallets to announce again:
 * every live wallet answers, the destroyed client doesn't. In Sodax's own code this belongs in its EVM provider, which
 * owns the wagmi config; here it uses `config._internal`, the one part of this file that is not public API.
 */
function forgetEvmWallet(config: WagmiConfig, ours: readonly unknown[]): void {
  const internal = (config as unknown as { _internal: WagmiInternal })._internal;
  internal.mipd?.reset();
  internal.connectors.setState(list => list.filter(c => !ours.includes(c)));
}
