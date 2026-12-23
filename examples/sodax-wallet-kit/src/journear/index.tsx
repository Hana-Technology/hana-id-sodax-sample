// What Sodax's wallet kit would ship as `@sodax/wallet-sdk-react/journear`: Journear Passport (sign-in with an
// email address) as one more wallet, switched on per partner. Shaped like the kit's optional Privy add-on
// (`@sodax/wallet-sdk-react/privy`): a subpath of its own, the only entry that loads Journear Passport's SDK, which is
// an optional peer dependency (`@hana-id/web`). A partner that never turns it on downloads none of it.
//
// It depends on the Stellar change proposed to Sodax's kit (`addStellarWalletModules` / `removeStellarWalletModules`
// from `@sodax/wallet-sdk-react/xchains/stellar`). EVM needs nothing new: the wallet announces itself (EIP-6963) and
// the kit's wagmi lists it. The SDK keeps one announcement per page, which follows the wallet however often it is
// turned off and on, so wagmi keeps one connector for it (see `isJournearPassportConnector`). Solana and Sui need
// nothing new either: where they are on, Journear Passport's Sodax add-on puts the wallet in the kit's Solana and Sui
// lists through the Wallet Standard (`chains.ts`).
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useXConnection, useXConnectors } from '@sodax/wallet-sdk-react';
import { addStellarWalletModules, removeStellarWalletModules } from '@sodax/wallet-sdk-react/xchains/stellar';
import { type JournearChains, listOnSolanaAndSui } from './chains.ts';

export type { JournearChains } from './chains.ts';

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
  /**
   * Also list the wallet on Solana devnet and Sui testnet (`chains.ts`), only where Journear has told you those
   * chains are on for your environment. Leave it out (the default) for EVM and Stellar only. Read once, when the wallet
   * starts.
   */
  chains?: JournearChains;
  /** Called when the wallet can't start (for example the page's address isn't registered for the key). */
  onError?: (error: unknown) => void;
  /**
   * Called once when the page loses its link to Journear Passport after the wallet started (its hidden frame was
   * removed or failed): the wallet can't do anything more on this page until it is reloaded, though the user is still
   * signed in. `userMessage` is Journear Passport's own sentence for it, for the user ("The connection to Journear
   * Passport was lost. Reload the page and try again."); `error` is the SDK's error.
   */
  onConnectionLost?: (userMessage: string, error: unknown) => void;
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

/**
 * Where the user's sign-in stands, for the kit's button and dialog. The user is signed in as soon as Journear
 * Passport's window has closed; the wallet follows a few seconds later (`loading`), and only then does the kit's own
 * connection exist. Show them as connected at once: no "waiting" dialog, no word about loading, no spinner.
 */
export type JournearSignIn = {
  signedIn: boolean;
  loading: boolean;
  /**
   * A returning user's short addresses while the wallet loads, where Journear has switched that on for the app. Not
   * confirmed yet: show them dimmed, with nothing to copy or select.
   */
  early: { evm?: string; stellar?: string } | null;
};
const SIGNED_OUT: JournearSignIn = { signedIn: false, loading: false, early: null };
let signIn = SIGNED_OUT;
let signInClient: Wallet['client'] | undefined;
const signInListeners = new Set<() => void>();

function setSignIn(client: Wallet['client'] | undefined): void {
  signInClient = client;
  const early = client?.unconfirmedAddresses;
  signIn = client
    ? {
        signedIn: client.walletLoading || client.status === 'logged_in',
        loading: client.walletLoading,
        early: early
          ? { ...(early.evm ? { evm: early.evm.display } : {}), ...(early.stellar ? { stellar: early.stellar.display } : {}) }
          : null,
      }
    : SIGNED_OUT;
  for (const l of signInListeners) l();
}

export const useJournearSignIn = (): JournearSignIn =>
  useSyncExternalStore(
    l => (signInListeners.add(l), () => signInListeners.delete(l)),
    () => signIn,
    () => SIGNED_OUT, // on a server: nobody is signed in yet
  );

/** Signs the user out while the wallet still loads: the kit has no connection to end yet. */
export function signOutOfJournear(): void {
  signInClient?.logout().catch(warn('Signing out'));
}

/**
 * For a signature asked for while the wallet still loads: call it in the click, before anything else. Journear
 * Passport's window opens then and says "Almost ready…", and the next signature uses it. `cancel()` closes it unused.
 */
export const prepareJournearApproval = (): { cancel(): void } => signInClient?.prepareApproval() ?? { cancel: () => undefined };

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
    unconfirmedAddresses: 'read-only', // a returning user's short addresses at once (useJournearSignIn)
  });
  evmConnectorId = client.eip6963?.info.rdns;
  return {
    client,
    stellarModule: new swk.HanaIdModule(client, { productId: swk.JOURNEAR_PASSPORT_MODULE_ID }),
    /** Takes the wallet out of the Solana and Sui lists, once it is in them. */
    unlistChains: () => {},
  };
}

/**
 * The add-on's own note, in the site's storage: Journear Passport last said the user is signed out on this site (here
 * or in another tab), with no sign-in since. The user's session itself lives with Journear Passport, out of this page's
 * reach until the SDK has loaded; the note lets a page load forget a remembered Stellar connection before it shows.
 * Only a sign-out writes it: a page that lost its link to Journear Passport doesn't know the user signed out (they
 * normally haven't), so it leaves the note as it is.
 *
 * One note for the whole web address, not one per publishable key: it is read as this module loads, before the
 * partner's setting (and so its key) is known, and the kit's remembered Stellar connection doesn't say which app it
 * came from either. Two apps on one web address share the kit's storage, and with it this note.
 */
const SIGNED_OUT_NOTE = 'journear-passport.signed-out';
function noteSignedOut(out: boolean): void {
  try {
    if (out) localStorage.setItem(SIGNED_OUT_NOTE, '1');
    else localStorage.removeItem(SIGNED_OUT_NOTE);
  } catch {
    // Storage refused (private mode, a full quota): the load then waits for the SDK, as without the note.
  }
}
function notedSignedOut(): boolean {
  try {
    return localStorage.getItem(SIGNED_OUT_NOTE) !== null;
  } catch {
    return false;
  }
}

/**
 * The user is signed out, as Journear Passport's SDK says it: no addresses and the status `'logged_out'`. When the
 * page's link to Journear Passport dies instead (its hidden frame was torn down or failed), the SDK also says the user
 * has no addresses, but that isn't a sign-out: the user is still signed in, and the next page load finds them so. The
 * SDK tells the two apart only by its status: `'error'` once the link has died (for good, on this page), `'logged_out'`
 * after a sign-out. It sets that status just after it says `accountsChanged` null, in the same call (SDK 0.5.2 and 0.7.0: see
 * test/fake-matches-sdk.test.ts, which checks it on the SDK's real client).
 */
const signedOut = (wallet: Wallet): boolean => wallet.client.status === 'logged_out' && wallet.client.addresses === null;

/** A kit call that failed after the add-on moved on: logged, as the kit logs its own. */
const warn = (what: string) => (error: unknown) => console.warn(`[journear-passport] ${what} failed:`, error);

// A page load after a sign-out this site heard of: the kit's store, read from the browser's storage when the kit
// loaded, may still name a Stellar connection to this wallet (another tab wrote it back). Forget it now, as this
// module loads, before anything renders: otherwise the kit shows "Connected" until the SDK has loaded and said the user
// is signed out (an effect would be too late too: the kit's hooks only see a change once their own effects have run).
// Signed in, there is no note and the kit reconnects silently, as before. Only a connection to this wallet is touched.
if (notedSignedOut()) {
  removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]).catch(warn('Forgetting the remembered Stellar connection'));
}

/**
 * Ends the kit's Stellar connection to this wallet when the wallet no longer has that account: the user signed out, or
 * signed in with another account. (Not when the page lost its link to Journear Passport: ending it there would also
 * remove it from the browser's storage, and the user, still signed in, would have to connect again after a reload.)
 * The Stellar Wallets Kit has no way for a wallet to say so, so without this the kit would go on showing the
 * connection, and write it back to the browser's storage on its next change of any kind, where the next page load of
 * any tab of the site reconnects it by asking the wallet for its address: for a signed-out user, a sign-in no click
 * started.
 *
 * It uses the Stellar change's own calls, without asking the wallet (whose `disconnect()` would sign out again):
 * taking the wallet out of the Stellar list forgets a connection to it, and a wallet already in the list goes straight
 * back in (the list refresh the second call starts replaces the first's, so the list never shows it gone).
 */
function endStellarConnection(wallet: Wallet, listed: boolean): void {
  removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]).catch(warn('Ending the Stellar connection'));
  if (listed) addStellarWalletModules([wallet.stellarModule]).catch(warn('Listing Journear Passport again'));
}

/**
 * The wallet goes: out of the Stellar list (a Stellar connection to it ends), and destroyed, so its EIP-6963 provider
 * ends an EVM connection and refuses everything until it is on again; its hidden frame goes.
 *
 * Also when it can't start (its link to Journear Passport failed while the page loaded), and there it also forgets a
 * Stellar connection the kit remembered, so the user connects again with a click next time (no sign-in window if they
 * are still signed in). Kept so on purpose: the Stellar change has no way to take a wallet out of the list and keep a
 * connection to it, and a failed start is usually one that fails again (the page's address not registered, a Content
 * Security Policy), where a kept connection could only show "Connected" for a wallet that can't sign. It can't reopen
 * the two-tab problem: a forgotten connection isn't reconnected, and none is written back.
 */
function turnOff(wallet: Wallet | undefined): void {
  if (!wallet) return;
  removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]).catch(warn('Removing Journear Passport from the Stellar list'));
  wallet.unlistChains();
  wallet.client.destroy();
  // Not when a newer wallet has started meanwhile (the switch turned on again): the sign-in shown is that one's.
  if (signInClient === wallet.client) setSignIn(undefined);
}

/**
 * Render once inside `SodaxWalletProvider` (with the EVM slot mounted). While `setting.socialLogin` is on, Journear
 * Passport is in the EVM and Stellar wallet lists; when it turns off (or the component unmounts) a connection to it
 * ends, it leaves the Stellar list (hide its EVM entry with `isJournearPassportConnector`), and its hidden frame is
 * removed. The user stays signed in to Journear Passport on this device for this partner (as after closing the tab).
 * When the wallet no longer has the account the kit's Stellar connection names (the user signed out on either chain or
 * in any tab of the site, the session ended, or another account signed in), that connection ends too, and a page load
 * finding the user signed out doesn't reconnect it. If the page loses its link to Journear Passport instead, the kit's
 * Stellar connection is left as it is (signing fails until the page is reloaded), and the reload reconnects it.
 */
export function JournearPassport(props: JournearPassportProps): null {
  const propsRef = useRef(props);
  propsRef.current = props;
  const on = props.setting?.socialLogin === true && props.setting.publishableKey !== '';
  const key = on ? props.setting?.publishableKey : undefined;
  // The kit's Stellar connection, as last rendered (the kit's store is read from the browser's storage at once): its
  // address when it is to this wallet, else null.
  const stellar = useXConnection({ xChainType: 'STELLAR' });
  const ourStellarAddress = useRef<string | null>(null);
  ourStellarAddress.current = stellar?.xConnectorId === JOURNEAR_PASSPORT_STELLAR_ID ? (stellar.xAccount.address ?? null) : null;

  useEffect(() => {
    if (!key) return;
    let stopped = false; // Off, unmounted, or StrictMode's first mount: a late step does nothing.
    let wallet: Wallet | undefined;
    let listed = false; // In the kit's Stellar list.
    let started = false; // `ready` resolved: a later `'error'` status is a lost link, not a failed start.
    let lostTold = false;
    // The page lost its link to Journear Passport after the wallet started: tell the page once, with Journear Passport's
    // own sentence. (A start that fails says `'error'` too; that one is `onError`'s, below.)
    const tellLost = (w: Wallet) => {
      if (stopped || lostTold) return;
      lostTold = true;
      const error = w.client.error;
      if (error) propsRef.current.onConnectionLost?.(error.userMessage, error);
    };
    importSdk()
      .then(sdk => {
        if (stopped) return;
        const w = (wallet = createWallet(sdk, propsRef.current, key)); // EVM: it announces itself now.
        const tellSignIn = () => {
          if (!stopped) setSignIn(w.client);
        };
        tellSignIn();
        w.client.on('walletLoadingChanged', tellSignIn);
        w.client.on('unconfirmedAddresses', tellSignIn);
        w.client.on('unconfirmedAddressesEnd', tellSignIn);
        w.client.on('statusChanged', status => {
          tellSignIn();
          if (started && status === 'error') tellLost(w);
        });
        // The wallet's addresses changed (another address: another account signed in; null: signed out here, in
        // another tab of the site or by the session's end, or the page lost its link to Journear Passport): a Stellar
        // connection that names another address ends (EVM hears it from the wallet itself, as from a browser wallet).
        // Not once the wallet is being turned off: `destroy()` says null, then drops the listener.
        w.client.on('accountsChanged', addresses => {
          if (stopped) return;
          const kept = ourStellarAddress.current;
          if (addresses !== null) {
            noteSignedOut(false);
            if (kept !== null && kept !== addresses.stellar) endStellarConnection(w, listed);
            return;
          }
          // Null: a sign-out, or a lost link (see `signedOut`), which the SDK's status tells apart once this event is
          // over. A lost link is no sign-out: no note, and the Stellar connection stays for the next page load.
          queueMicrotask(() => {
            if (stopped || w.client.destroyed || !signedOut(w)) return;
            noteSignedOut(true);
            if (kept !== null) endStellarConnection(w, listed);
          });
        });
        return w.client.ready;
      })
      // Stellar: the kit gives a wallet 500 ms to say it is available, so add it once the hidden frame is up. The kit
      // then reconnects a Stellar connection it remembers by asking the wallet for its address; for a signed-out user
      // (known once `ready` has resolved) that would be a sign-in no click started, so the connection ends first.
      .then(() => {
        if (stopped || !wallet) return;
        started = true;
        if (wallet.client.status === 'error') tellLost(wallet); // lost just after it started
        if (signedOut(wallet)) {
          noteSignedOut(true);
          if (ourStellarAddress.current !== null) endStellarConnection(wallet, false);
        } else if (wallet.client.status === 'logged_in') {
          noteSignedOut(false);
        }
        listed = true;
        const w = wallet;
        // Solana and Sui, where configured: their own lists, through the Wallet Standard. A chain that can't be listed
        // is logged and leaves the wallet on the others.
        const chains = propsRef.current.chains;
        const onChains =
          chains && (chains.solana || chains.sui)
            ? listOnSolanaAndSui(w.client, chains, () => stopped, (chain, e) => warn(`Listing Journear Passport on ${chain}`)(e)).then(
                unlist => {
                  if (stopped) unlist();
                  else w.unlistChains = unlist;
                },
              )
            : undefined;
        return Promise.all([addStellarWalletModules([w.stellarModule]), onChains]);
      })
      .catch(error => {
        if (stopped) return;
        stopped = true; // Before turnOff: its destroy() says null, which must not list the dead wallet again.
        propsRef.current.onError?.(error);
        turnOff(wallet); // A wallet that can't start leaves the lists (see turnOff).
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
    // Clears it at once, then refreshes the list.
    removeStellarWalletModules([JOURNEAR_PASSPORT_STELLAR_ID]).catch(warn('Forgetting the remembered Stellar connection'));
    propsRef.current.onRememberedConnectionEnded?.();
  }, [remembered]);

  return null;
}
