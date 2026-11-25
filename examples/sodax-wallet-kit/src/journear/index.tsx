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
import { disconnect, getAccount } from 'wagmi/actions';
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
};

/** The Stellar connector id of the wallet in this kit: an id without "hana", which the kit's brand calls for Hana
 * Wallet (a different product, the browser extension) would otherwise catch. */
export const JOURNEAR_PASSPORT_STELLAR_ID = 'journear-passport';

type HanaClient = Awaited<ReturnType<typeof loadSdk>>['client'];

async function loadSdk(props: JournearPassportProps, setting: JournearPassportSetting) {
  // The only place Journear Passport's SDK is imported: a dynamic import, so bundlers put it in its own chunk.
  const [{ createHana }, { HanaIdModule, JOURNEAR_PASSPORT_MODULE_ID }] = await Promise.all([
    import('@hana-id/web'),
    import('@hana-id/web/stellar-wallets-kit'),
  ]);
  const [firstChain] = props.evmChains;
  const client = createHana({
    publishableKey: setting.publishableKey,
    environment: props.environment,
    ...(firstChain
      ? { evm: { chains: props.evmChains.map(c => ({ id: c.id, rpcUrl: c.rpcUrl })), defaultChainId: firstChain.id } }
      : {}),
    stellar: { networkPassphrase: props.stellarNetworkPassphrase },
  });
  const stellarModule = new HanaIdModule(client, { productId: JOURNEAR_PASSPORT_MODULE_ID });
  return { client, stellarModule };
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
    let client: HanaClient | undefined;

    (async () => {
      const loaded = await loadSdk(propsRef.current, { socialLogin: true, publishableKey: key });
      client = loaded.client;
      if (stopped) return;
      // The kit gives a Stellar wallet 500 ms to say it is available: add it once the hidden frame is up.
      await client.ready;
      if (stopped) return;
      await addStellarWalletModules([loaded.stellarModule]);
    })().catch(async error => {
      if (stopped) return;
      propsRef.current.onError?.(error);
      // A wallet that can't start leaves the lists again (its EVM announcement came before the failure).
      if (client) await dropEvmConnector(wagmiConfig, client.ethereum);
      client?.destroy();
    });

    return () => {
      stopped = true;
      const leaving = client;
      void (async () => {
        await removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]);
        if (leaving) await dropEvmConnector(wagmiConfig, leaving.ethereum);
        leaving?.destroy();
      })();
    };
  }, [key, wagmiConfig]);

  return null;
}

/**
 * Takes the wallet out of the kit's wagmi connectors (EIP-6963 has no "gone" event, so wagmi keeps every wallet that
 * ever announced itself). In Sodax's own code this belongs in its EVM provider, which owns the wagmi config; here it
 * uses wagmi's internal connector store, the one part of this file that is not public API.
 */
async function dropEvmConnector(config: ReturnType<typeof useConfig>, provider: unknown): Promise<void> {
  const ours: Array<(typeof config.connectors)[number]> = [];
  for (const connector of config.connectors) {
    if ((await connector.getProvider().catch(() => undefined)) === provider) ours.push(connector);
  }
  if (ours.length === 0) return;
  const active = getAccount(config).connector;
  if (active && ours.includes(active)) await disconnect(config, { connector: active }).catch(() => undefined);
  const internal = (config as unknown as { _internal: { connectors: { setState(f: (x: readonly unknown[]) => unknown[]): void } } })._internal;
  internal.connectors.setState(list => list.filter(c => !ours.includes(c as (typeof ours)[number])));
}
