// What Sodax's wallet kit would ship as `@sodax/wallet-sdk-react/journear`: Journear Passport (sign-in with Google or
// email) as one more wallet, switched on per partner. Shaped like the kit's optional Privy add-on
// (`@sodax/wallet-sdk-react/privy`): a subpath of its own, the only entry that loads Journear Passport's SDK, which is
// an optional peer dependency (`@hana-id/web`). A partner that never turns it on downloads none of it.
//
// It depends on the Stellar change proposed to Sodax's kit (`addStellarWalletModules` / `removeStellarWalletModules`
// from `@sodax/wallet-sdk-react/xchains/stellar`). EVM needs nothing new: the wallet announces itself (EIP-6963) and
// the kit's wagmi lists it. The SDK keeps one announcement per page, which follows the wallet however often it is
// turned off and on, so wagmi keeps one connector for it (see `isJournearPassportConnector`).
import { useEffect, useRef } from 'react';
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

// The EVM connector's id in the kit's wagmi: the SDK's EIP-6963 `rdns`, known once the wallet has been on in this page.
let evmConnectorId: string | undefined;

/**
 * True for Journear Passport's EVM connector. wagmi keeps it after the switch turns off (connecting through it then
 * fails with "Journear Passport is turned off on this page."), so leave it out of the EVM wallet list you show while
 * the partner's switch is off. With the switch off since the page loaded there is no such connector at all.
 */
export const isJournearPassportConnector = (connector: { id: string }): boolean => connector.id === evmConnectorId;

// The only place Journear Passport's SDK is imported: a dynamic import, so bundlers put it in its own chunk.
const importSdk = () => Promise.all([import('@hana-id/web'), import('@hana-id/web/stellar-wallets-kit')]);
type Sdk = Awaited<ReturnType<typeof importSdk>>;
type Wallet = ReturnType<typeof createWallet>;

function createWallet([{ createHana }, swk]: Sdk, props: JournearPassportProps, publishableKey: string) {
  const [firstChain] = props.evmChains;
  const client = createHana({
    publishableKey,
    environment: props.environment,
    ...(firstChain
      ? { evm: { chains: props.evmChains.map(c => ({ id: c.id, rpcUrl: c.rpcUrl })), defaultChainId: firstChain.id } }
      : {}),
    stellar: { networkPassphrase: props.stellarNetworkPassphrase },
  });
  evmConnectorId = client.eip6963?.info.rdns;
  return { client, stellarModule: new swk.HanaIdModule(client, { productId: swk.JOURNEAR_PASSPORT_MODULE_ID }) };
}

/**
 * Ends the kit's Stellar connection to this wallet, for a user who is signed out of Journear Passport. The Stellar
 * Wallets Kit has no way for a wallet to say so, so without this the kit would go on showing the connection, and write
 * it back to the browser's storage on its next change of any kind, where the next page load of any tab of the site
 * reconnects it by asking the wallet for its address: for a signed-out user, a sign-in no click started.
 *
 * It uses the Stellar change's own calls, without asking the wallet (whose `disconnect()` would sign out again):
 * taking the wallet out of the Stellar list forgets a connection to it, and a wallet already in the list goes straight
 * back in (the list refresh the second call starts replaces the first's, so the list never shows it gone).
 */
function endStellarConnection(wallet: Wallet, listed: boolean): void {
  void removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]);
  if (listed) void addStellarWalletModules([wallet.stellarModule]);
}

/** The wallet goes: out of the Stellar list (a Stellar connection to it ends), and destroyed, so its
 * EIP-6963 provider ends an EVM connection and refuses everything until it is on again; its hidden frame goes. */
function turnOff(wallet: Wallet | undefined): void {
  if (!wallet) return;
  void removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]);
  wallet.client.destroy();
}

/**
 * Render once inside `SodaxWalletProvider` (with the EVM slot mounted). While `setting.socialLogin` is on, Journear
 * Passport is in the EVM and Stellar wallet lists; when it turns off (or the component unmounts) a connection to it
 * ends, it leaves the Stellar list (hide its EVM entry with `isJournearPassportConnector`), and its hidden frame is
 * removed. The user stays signed in to Journear Passport on this device for this partner (as after closing the tab).
 * When the user signs out of Journear Passport (a Disconnect on either chain, in any tab of the site, or the session's
 * end), the kit's Stellar connection to it ends too, and a page load finding the user signed out doesn't reconnect it.
 */
export function JournearPassport(props: JournearPassportProps): null {
  const propsRef = useRef(props);
  propsRef.current = props;
  const on = props.setting?.socialLogin === true && props.setting.publishableKey !== '';
  const key = on ? props.setting?.publishableKey : undefined;
  // The kit's Stellar connection, as last rendered (the kit's store is read from the browser's storage at once).
  const stellar = useXConnection({ xChainType: 'STELLAR' });
  const stellarIsOurs = useRef(false);
  stellarIsOurs.current = stellar?.xConnectorId === JOURNEAR_PASSPORT_STELLAR_ID;

  useEffect(() => {
    if (!key) return;
    let stopped = false; // Off, unmounted, or StrictMode's first mount: a late step does nothing.
    let wallet: Wallet | undefined;
    let listed = false; // In the kit's Stellar list.
    importSdk()
      .then(sdk => {
        if (stopped) return;
        const w = (wallet = createWallet(sdk, propsRef.current, key)); // EVM: it announces itself now.
        // Signed out, here, in another tab of the site or by the session's end, ends the Stellar connection too (EVM
        // hears it from the wallet itself, as from a browser wallet that locks). `destroy()` drops the listener.
        w.client.on('accountsChanged', addresses => {
          if (addresses === null && !stopped && stellarIsOurs.current) endStellarConnection(w, listed);
        });
        return w.client.ready;
      })
      // Stellar: the kit gives a wallet 500 ms to say it is available, so add it once the hidden frame is up. The kit
      // then reconnects a Stellar connection it remembers by asking the wallet for its address; for a signed-out user
      // (known once `ready` has resolved) that would be a sign-in no click started, so the connection ends first.
      .then(() => {
        if (stopped || !wallet) return;
        if (wallet.client.addresses === null && stellarIsOurs.current) endStellarConnection(wallet, false);
        listed = true;
        return addStellarWalletModules([wallet.stellarModule]);
      })
      .catch(error => {
        if (stopped) return;
        propsRef.current.onError?.(error);
        turnOff(wallet); // A wallet that can't start leaves the lists.
      });
    return () => {
      stopped = true;
      turnOff(wallet);
    };
  }, [key]);

  // A visit where the switch is off (the setting has loaded: `undefined` is "still loading" and changes nothing), but
  // the kit still remembers a Stellar connection to this wallet from an earlier visit. Nothing could sign for it, so
  // forget it, without loading the SDK. (While the wallet is still listed, turning off does it.) EVM needs nothing:
  // wagmi finds no connector for the remembered connection, and the kit then clears its own.
  const loadedOff = props.setting !== undefined && !on;
  const listed = useXConnectors({ xChainType: 'STELLAR' }).some(c => c.id === JOURNEAR_PASSPORT_STELLAR_ID);
  const remembered = loadedOff && !listed && stellar?.xConnectorId === JOURNEAR_PASSPORT_STELLAR_ID;
  const cleared = useRef(false); // Once, also under StrictMode's second mount.
  useEffect(() => {
    if (!remembered) cleared.current = false;
    if (!remembered || cleared.current) return;
    cleared.current = true;
    void removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]); // Clears it at once, then refreshes the list.
    propsRef.current.onRememberedConnectionEnded?.();
  }, [remembered]);

  return null;
}
