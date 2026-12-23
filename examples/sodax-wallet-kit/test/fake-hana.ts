// A stand-in for Journear Passport's SDK (`@hana-id/web` 0.10.2) in tests: no network, no real
// sign-in window. It keeps what the add-on and the kit rely on, as the real SDK does it (dist/lib/client/client.js,
// ethereum.js, stellar-wallets-kit.js, sign-out-mark.js; the partner guide's "Turning the wallet off and on", "A repeat
// login() joins", "Your own loading state" and the 0.5.1, 0.5.2 and 0.7.0 release notes):
// - construction adds a hidden iframe; `ready` resolves once it is up, and the client's `hana.ethereum` then says
//   `connect`, and `accountsChanged` with the account when the user is still signed in on this device;
// - ONE EIP-6963 entry per page (`hana.eip6963`, frozen `{ info, provider }`, one uuid for the page's lifetime),
//   announced by every client at creation and on every `eip6963:requestProvider` while any client lives. Its provider
//   follows the newest live client: it forwards requests to it, says what changed when it moves (accounts, then
//   `connect` or `disconnect`), and with no live client rejects with 4900 "Journear Passport is turned off on this
//   page.";
// - `destroy()`: the entry moves on (or goes quiet), then the client's own `hana.ethereum` refuses everything with
//   4900, says `accountsChanged []` and `disconnect`, and drops its listeners; the frame goes; `destroyed` is true;
// - `logout()` signs the user out on this device, and the client's `hana.ethereum` says `accountsChanged []`; the
//   Stellar Wallets Kit module's `disconnect()` is `hana.logout()`;
// - since 0.5.1, `hana.ethereum` answers `wallet_revokePermissions` (what wagmi's disconnect sends) naming
//   `eth_accounts` with that same `logout()`, and `null`; naming only other permissions revokes nothing (`null`);
//   malformed params are -32602 and sign nothing out; a second call while one runs joins it. `eth_accounts` and
//   `eth_requestAccounts` asked while a sign-out runs wait for it (at most 5 s);
// - a sign-in (`hana.login()`, and so `eth_requestAccounts` or the Stellar module's `getAddress()` while signed out) is
//   the sign-in window, where the user signs in with one account or another: `chooser.pick` says which,
//   `signIns` counts them. After waiting for a sign-out, the browser no longer lets the window open from the click, so
//   the sign-in goes through Journear Passport's in-page "Sign in with Journear Passport" button instead (`signIns.via`
//   says which); `wallet_requestPermissions` is 4200, as in the real SDK, so wagmi goes on to `eth_requestAccounts`;
// - since 0.7.0 a sign-in has two steps, as the real one: the user in the window (status `'logging_in'`), then the
//   wallet loading once the window has done its part (`walletLoading` true, said by `walletLoadingChanged` just before
//   the real client's `loginProgress: chain`). It ends with `accountsChanged` (the client's, then `hana.ethereum`'s),
//   the status `'logged_in'`, then `walletLoadingChanged` false. By default both steps pass at once; with
//   `signInPace.hold` each waits for `signInStep()`. A repeat `login()` (or `eth_requestAccounts`, `getAddress()`)
//   while one runs JOINS it: no second sign-in, the same addresses or the same error. `cancelLogin()` ends it for every
//   call that joined (`login_cancelled`, the status back to `'logged_out'`). `walletReady()` as the real one;
// - since 0.7.0, `logout()` first writes the page-side sign-out mark (`hana.signed-out.…` in the page's localStorage)
//   and removes it once the device is signed out. A client that starts and finds one (the page went away before the
//   sign-out finished) signs the device out before anything else and shows no restored sign-in: at `ready` only the
//   status `'logged_out'`, no `accountsChanged`. A sign-in that finishes removes any mark;
// - a Stellar signature while signed out fails with the vault's "Not logged in" (4100);
// - `hana.addresses` (`{ evm, stellar }` while signed in, else null; known once `ready` has resolved) and the client's
//   own `accountsChanged` event (`hana.on('accountsChanged', cb)`: the addresses, or null when the user is signed out,
//   here or in another tab, and when the client loses its vault, which `destroy()` does before it drops its listeners,
//   as the real client's `destroy()` ends its vault connection first); a sign-in in another tab with another account
//   moves this tab to it with no null in between (`signInElsewhere`);
// - `hana.status` and its `statusChanged` event: `'logged_in'` or `'logged_out'` once ready, set just after the
//   `accountsChanged` that changes it (the real client's `#setAddresses`, then `#setStatus`); `'error'` once the page has
//   lost its link to the vault (`loseLink`: the real client's `#onDisconnect`, which says `accountsChanged` null first,
//   while the status is still `'logged_in'`, then sets `'error'` and `hana.error`, the SDK's own 4900 HanaError;
//   `hana.ethereum` then says `accountsChanged []` and `disconnect` (4900) and refuses every request with 4900). The
//   user stays signed in on the device; that page hears nothing more from it. test/fake-matches-sdk.test.ts drives the
//   installed SDK's real client through the same cases and checks this order;
// - other tabs: a sign-out ends the session in every tab of the site (the real vault broadcasts it to the app's other
//   tabs, whose clients then say `accountsChanged` null and their `hana.ethereum` `accountsChanged []`). A test that
//   opens two "tabs" loads one copy of this module per tab (`vi.resetModules()`); the copies find each other through
//   `globalThis`. All tabs share one window here, which real tabs don't: a tab's EIP-6963 entry answers
//   `eip6963:requestProvider` only while `globalThis.__fakeHanaTab` names that tab (see `tab` below), so a tab loaded
//   later doesn't pick up an earlier tab's wallet.
// Every client the test creates is kept in `clients`, so a test can count the live ones.

// The SDK's own error (and so its own `userMessage` wording), by path: `@hana-id/web` is this file in tests.
import { ErrorCode } from '@hana-id/core';
import { type HanaError, hanaError, toProviderRpcError } from '../node_modules/@hana-id/web/dist/lib/client/errors.js';

type Status = 'unlocking' | 'logged_out' | 'logging_in' | 'logged_in' | 'error';

export const RDNS = 'dev.workers.tingtc.hana-id-auth-sandbox-dev';
export const NAME = 'Journear Passport';
export const ADDRESS = '0x1111111111111111111111111111111111111111';
export const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';
const CHAIN = '0x14a34'; // 84532, Base Sepolia
export const TURNED_OFF = 'Journear Passport is turned off on this page.';
export const NOT_LOGGED_IN = 'Not logged in';
/** The page-side sign-out mark's key starts so (the SDK's SIGN_OUT_MARK_PREFIX); then the vault origin and the key. */
export const SIGN_OUT_MARK_PREFIX = 'hana.signed-out.';
const VAULT_ORIGIN = 'https://vault.fake.invalid';
/** How long account requests wait for a sign-out in flight, at most (the SDK's SIGN_OUT_WAIT_MS). */
const SIGN_OUT_WAIT_MS = 5_000;

// Two accounts, each with its own wallets. The user signs in with one of them in the sign-in window.
type Account = { evm: string; stellar: string };
export const ACCOUNT_A: Account = { evm: ADDRESS, stellar: STELLAR_ADDRESS };
export const ACCOUNT_B: Account = {
  evm: '0x2222222222222222222222222222222222222222',
  stellar: 'GARCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCFRVX',
};
const ACCOUNTS: Record<'a' | 'b', Account> = { a: ACCOUNT_A, b: ACCOUNT_B };
/** Which account the user signs in with at the next sign-in window. */
export const chooser: { pick: 'a' | 'b' } = { pick: 'a' };
/** How many sign-ins there were (in this page load), and how each began: the window, or the in-page button. */
export const signIns = { count: 0, via: [] as ('window' | 'button')[] };
/** How long the next sign-outs take, to test a Connect while one is still running (0: at once). */
export const logoutDelay = { ms: 0 };
/** Set to make the next sign-outs fail (the wallet's `logout()` rejects, and the user stays signed in). */
export const logoutFails = { value: false };
/**
 * Set to make the Stellar module's next `isAvailable()` reject, `ms` after it is asked (the kit's list refresh then
 * rejects). Shared by every tab's copy of this module, so a test can set it before a tab loads.
 */
export const isAvailableFails: { value: boolean; ms: number } = ((globalThis as { __fakeHanaIsAvailableFails?: { value: boolean; ms: number } }).__fakeHanaIsAvailableFails ??= { value: false, ms: 0 });

type Listener = (...args: unknown[]) => void;

// The tab this copy of the module belongs to (see the header): the value of `globalThis.__fakeHanaTab` when it loaded.
const tabs = globalThis as { __fakeHanaTab?: string; __fakeHanaClients?: Set<FakeClient> };
const tab = tabs.__fakeHanaTab;
/** Every client of every tab, for a sign-out to reach the other tabs (as the vault's broadcast does). */
const everyTab = (tabs.__fakeHanaClients ??= new Set<FakeClient>());

// Counts how often this module is evaluated: in a test that reloads the page (`vi.resetModules()`), a load of the
// add-on that never imports the SDK leaves it unchanged.
const g = globalThis as { __fakeHanaLoads?: number };
g.__fakeHanaLoads = (g.__fakeHanaLoads ?? 0) + 1;

// The user's sign-in on this device (which account), which the real vault remembers across page loads (in its own
// storage).
const SIGNED_IN = 'fake-hana.signed-in';
const account = (): Account | null => {
  const k = localStorage.getItem(SIGNED_IN);
  return k === 'a' || k === 'b' ? ACCOUNTS[k] : null;
};
const signedIn = () => account() !== null;
/**
 * Set `hold` to keep the next sign-ins at each of their two steps (the user in the window; the wallet loading) until a
 * `signInStep()`; otherwise they pass at once.
 */
export const signInPace = { hold: false };
const stepWaiters: (() => void)[] = [];
/** Lets the oldest held sign-in step pass. */
export function signInStep(): void {
  stepWaiters.shift()?.();
}
const nextStep = () => (signInPace.hold ? new Promise<void>(r => void stepWaiters.push(r)) : Promise.resolve());

const rpcError = (code: number, message: string) => Object.assign(new Error(message), { code });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

class Emitter {
  #listeners = new Map<string, Set<Listener>>();
  on(event: string, f: Listener) {
    let set = this.#listeners.get(event);
    if (!set) this.#listeners.set(event, (set = new Set()));
    set.add(f);
    return this;
  }
  removeListener(event: string, f: Listener) {
    this.#listeners.get(event)?.delete(f);
    return this;
  }
  removeAllListeners() {
    this.#listeners.clear();
  }
  listenerCount() {
    let n = 0;
    for (const s of this.#listeners.values()) n += s.size;
    return n;
  }
  protected emit(event: string, ...args: unknown[]) {
    for (const f of [...(this.#listeners.get(event) ?? [])]) f(...args);
  }
}

/** What a client's `hana.ethereum` needs from its client (the real SDK's EthereumHost). */
interface Host {
  /** The client's sign-in (`hana.login()`), through the window or, after a wait, the in-page button. */
  login(via: 'window' | 'button'): Promise<Account>;
  logout(): Promise<void>;
  /** The client's sign-outs in flight, settling when they have; null when none. */
  signingOut(): Promise<void> | null;
  /** The client takes the device's sign-in as it is now (after a sign-in). */
  refresh(): void;
  /** True while the client is finishing a sign-out an earlier page left (its mark): the device's sign-in isn't shown. */
  hidesRestored(): boolean;
}

const disconnected = () => rpcError(4900, 'The Journear Passport vault is disconnected');

/** A client's own `hana.ethereum`. */
class FakeEthereum extends Emitter {
  accounts: string[] = [];
  connected = false;
  retired = false;
  readonly calls: string[] = [];
  /** The client lost its link to the vault: every request fails with 4900 (the real provider's `disconnected()`). */
  linkLost = false;
  /** The page's entry, told of every event before the public listeners (the real SDK's module-private sink). */
  sink: ((event: string, args: unknown[]) => void) | null = null;
  /** The sign-out a wallet_revokePermissions started, until it settles: another revoke joins it. */
  #signingOut: Promise<void> | null = null;

  constructor(readonly host: Host) {
    super();
  }

  say(event: string, ...args: unknown[]) {
    this.sink?.(event, args);
    this.emit(event, ...args);
  }
  async request({ method, params }: { method: string; params?: unknown }): Promise<unknown> {
    this.calls.push(method);
    if (this.retired || this.linkLost) throw disconnected();
    switch (method) {
      case 'eth_requestAccounts': {
        // After a wait, the sign-in window can't open from the click: the in-page button instead.
        const waited = await this.#signOutWait();
        if (this.retired) throw disconnected();
        if (account() === null || this.host.hidesRestored()) {
          // A sign-in (or one already running, which this joins): the client says what changed.
          const signedIn = await this.host.login(waited ? 'button' : 'window').catch((e: unknown) => {
            throw toProviderRpcError(e);
          });
          return [signedIn.evm];
        }
        const evm = (account() as Account).evm;
        this.host.refresh();
        if (this.accounts.join() !== evm) {
          this.accounts = [evm];
          this.say('accountsChanged', [evm]);
        }
        return [evm];
      }
      case 'eth_accounts':
        await this.#signOutWait();
        if (this.retired) throw disconnected();
        return [...this.accounts];
      case 'wallet_revokePermissions':
        return this.#revokePermissions(params);
      case 'eth_chainId':
        return CHAIN;
      case 'personal_sign':
        return `0x${'ab'.repeat(65)}`;
      default:
        // wallet_requestPermissions and wallet_getPermissions included, as in the real SDK.
        throw rpcError(4200, `Journear Passport does not support ${method}`);
    }
  }
  /** As the real SDK: `[{ eth_accounts: {} }]` signs out (hana.logout()) and answers null. */
  #revokePermissions(params: unknown): Promise<null> | null {
    const p = Array.isArray(params) && params.length === 1 ? params[0] : undefined;
    if (!isObject(p)) throw rpcError(-32602, 'wallet_revokePermissions takes [{ eth_accounts: {} }]');
    const names = Object.keys(p);
    if (names.length === 0 || names.some(n => n.length === 0 || !isObject(p[n]))) {
      throw rpcError(-32602, 'wallet_revokePermissions takes [{ <permission>: {} }] with at least one permission');
    }
    if (!Object.hasOwn(p, 'eth_accounts')) return null;
    if (this.#signingOut === null) {
      const run = this.host.logout();
      this.#signingOut = run;
      const done = () => {
        if (this.#signingOut === run) this.#signingOut = null;
      };
      run.then(done, done);
    }
    return this.#signingOut.then(() => null);
  }
  /** Settles when the sign-outs in flight have, or after SIGN_OUT_WAIT_MS: true if it waited. */
  #signOutWait(): Promise<boolean> {
    const pending = [this.#signingOut, this.host.signingOut()].filter((x): x is Promise<void> => x !== null);
    if (pending.length === 0) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      const timer = setTimeout(() => resolve(true), SIGN_OUT_WAIT_MS);
      void Promise.allSettled(pending).then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }
  /** The vault is up: `connect`, then the restored sign-in (none when a sign-out mark is being finished). */
  ready(signedInAs: Account | null) {
    if (this.retired) return;
    this.connected = true;
    this.say('connect', { chainId: CHAIN });
    if (signedInAs) {
      this.accounts = [signedInAs.evm];
      this.say('accountsChanged', [signedInAs.evm]);
    }
  }
  /** The client lost its link to the vault, as the real provider's `disconnected()`. */
  loseLink() {
    if (this.retired || this.linkLost) return;
    this.linkLost = true;
    if (this.accounts.length) {
      this.accounts = [];
      this.say('accountsChanged', []);
    }
    if (this.connected) {
      this.connected = false;
      this.say('disconnect', disconnected());
    }
  }
  retire() {
    this.retired = true;
    if (this.accounts.length) this.emit('accountsChanged', []);
    if (this.connected) this.emit('disconnect', rpcError(4900, 'The Journear Passport vault is disconnected'));
    this.accounts = [];
    this.connected = false;
    this.removeAllListeners();
  }
}

/** The page's one EIP-6963 provider: follows the newest live client. */
class EntryProvider extends Emitter {
  readonly isHanaId = true;
  #current: FakeEthereum | null = null;
  #accounts: string[] = [];
  #connected = false;

  request(args: { method: string; params?: unknown }): Promise<unknown> {
    return this.#current === null ? Promise.reject(rpcError(4900, TURNED_OFF)) : this.#current.request(args);
  }
  #say(event: string, args: unknown[]) {
    if (event === 'accountsChanged') this.#accounts = [...(args[0] as string[])];
    else if (event === 'connect') {
      if (this.#connected) return;
      this.#connected = true;
    } else if (event === 'disconnect') {
      if (!this.#connected) return;
      this.#connected = false;
    }
    this.emit(event, ...args);
  }
  #sink = (event: string, args: unknown[]) => this.#say(event, args);
  bind(to: FakeEthereum | null) {
    if (this.#current === to) return;
    if (this.#current) this.#current.sink = null;
    this.#current = to;
    if (to) to.sink = this.#sink;
    const next = to ? { accounts: to.accounts, connected: to.connected } : { accounts: [] as string[], connected: false };
    if (next.accounts.join() !== this.#accounts.join()) this.#say('accountsChanged', [[...next.accounts]]);
    if (next.connected && !this.#connected) this.#say('connect', [{ chainId: CHAIN }]);
    if (!next.connected && this.#connected) this.#say('disconnect', [rpcError(4900, TURNED_OFF)]);
  }
}

type Detail = { info: { uuid: string; name: string; icon: string; rdns: string }; provider: EntryProvider };
// The page's entry, in module memory: a page load (a new module) starts without one.
let entry: Detail | undefined;
const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: entry }));
/** `eip6963:requestProvider`: answered by the tab being loaded only (all tabs share one window here). */
const answer = () => {
  if (tabs.__fakeHanaTab === tab) announce();
};

type SignInRun = { promise: Promise<Account>; cancel: (e: unknown) => void; loading: boolean; over: boolean };

export class FakeClient {
  readonly ethereum = new FakeEthereum({
    login: via => this.#login(via),
    logout: () => this.logout(),
    signingOut: () => this.#signingOut(),
    refresh: () => this.refresh(),
    hidesRestored: () => this.#hideRestored,
  });
  readonly ready: Promise<void>;
  readonly frame: HTMLIFrameElement;
  destroyed = false;

  constructor(readonly config: { publishableKey: string }) {
    this.frame = document.createElement('iframe');
    this.frame.name = `hana-vault-${Math.random().toString(16).slice(2)}`;
    this.frame.style.display = 'none';
    this.frame.srcdoc = ''; // happy-dom loads no page for it (the real frame loads Journear Passport's vault)
    document.body.appendChild(this.frame);
    entry ??= Object.freeze({
      info: Object.freeze({ uuid: crypto.randomUUID(), name: NAME, icon: 'data:image/svg+xml,<svg/>', rdns: RDNS }),
      provider: new EntryProvider(),
    });
    if (live().length === 0) window.addEventListener('eip6963:requestProvider', answer);
    clients.push(this);
    everyTab.add(this);
    entry.provider.bind(this.ethereum);
    announce();
    this.#markKey = `${SIGN_OUT_MARK_PREFIX}${VAULT_ORIGIN}|${config.publishableKey}`;
    const fail = failNextStart.value;
    failNextStart.value = false;
    this.ready = fail
      ? Promise.reject(Object.assign(new Error('This web address is not registered for the app'), { code: 'origin_not_allowed' }))
      : Promise.resolve().then(() => {
          this.ethereum.ready(this.#hideRestored ? null : account());
          this.refresh();
          if (this.#status === 'unlocking') this.#setStatus(this.#addresses === null ? 'logged_out' : 'logged_in');
        });
    this.ready.catch(() => undefined);
    // A sign-out an earlier page of this site asked for and did not see finished (its mark): finished now, before
    // anything else, and the sign-in it ends is never shown.
    const left = this.#readMark();
    if (left !== null) {
      this.#hideRestored = true;
      const replay = this.#signOut(left);
      replay.then(() => void (this.#hideRestored = false), () => undefined);
    }
  }

  // The client's own events (`hana.on`), apart from `hana.ethereum`'s.
  readonly #events = new (class extends Emitter {
    say(event: string, ...args: unknown[]) {
      this.emit(event, ...args);
    }
  })();
  #addresses: Account | null = null;
  #status: Status = 'unlocking';
  #linkLost = false;
  #error: HanaError | null = null;
  /** The sign-in running (`login()`), which a repeat call joins; null when none. */
  #signIn: SignInRun | null = null;
  #walletLoading = false;
  /** Finishing an earlier page's sign-out (its mark): the device's sign-in isn't taken meanwhile. */
  #hideRestored = false;
  readonly #markKey: string;

  /** As the real client's `hana.status` (see the header). */
  get status() {
    return this.#status;
  }
  /** As the real client's `hana.error`: here only the lost link's (the SDK's own HanaError, with its `userMessage`). */
  get error(): HanaError | null {
    return this.#error;
  }
  /** True once the client lost its link to the vault (`loseLink`). */
  get linkLost() {
    return this.#linkLost;
  }
  /** `{ evm, stellar }` while signed in, else null (as the real client's, once `ready` has resolved). */
  get addresses(): Account | null {
    return this.#addresses === null ? null : { ...this.#addresses };
  }
  /** As the real client's: a returning user's addresses while the wallet loads, not confirmed yet; else null. */
  get unconfirmedAddresses() {
    return this.#early;
  }
  #early: { evm: { display: string; readOnlyAddress: string }; stellar: { display: string; readOnlyAddress: string } } | null = null;
  /** Journear Passport sends the early addresses of the account that is signing in (while its wallet loads). */
  sendEarly() {
    const { evm, stellar } = ACCOUNTS[chooser.pick];
    this.#early = {
      evm: { display: `${evm.slice(0, 6)}…${evm.slice(-4)}`, readOnlyAddress: evm },
      stellar: { display: `${stellar.slice(0, 5)}…${stellar.slice(-4)}`, readOnlyAddress: stellar },
    };
    this.#events.say('unconfirmedAddresses', { attempt: '1', addresses: this.#early });
  }
  #endEarly(outcome: 'confirmed' | 'discard') {
    if (!this.#early) return;
    this.#early = null;
    this.#events.say('unconfirmedAddressesEnd', { attempt: '1', outcome });
  }
  /** As the real client's: true while a sign-in is loading the wallet (after its window has done its part). */
  get walletLoading() {
    return this.#walletLoading;
  }
  on(event: 'accountsChanged', f: (addresses: Account | null) => void): this;
  on(event: 'statusChanged', f: (status: Status) => void): this;
  on(event: 'walletLoadingChanged', f: (loading: boolean) => void): this;
  on(event: 'unconfirmedAddresses' | 'unconfirmedAddressesEnd', f: () => void): this;
  on(event: string, f: (arg: never) => void): this {
    this.#events.on(event, f as Listener);
    return this;
  }
  off(event: 'accountsChanged' | 'statusChanged' | 'walletLoadingChanged', f: (arg: never) => void): this {
    this.#events.removeListener(event, f as Listener);
    return this;
  }
  #setStatus(s: Status) {
    if (this.#status === s) return;
    this.#status = s;
    this.#events.say('statusChanged', s);
  }
  /** Takes the device's sign-in as it is now; says `accountsChanged` if it changed. */
  refresh() {
    if (this.destroyed || this.#linkLost) return;
    this.#take(this.#hideRestored ? null : account());
    // The status follows the event, as in the real client (which leaves 'unlocking' to `ready` and 'logging_in' to the
    // sign-in).
    if (this.destroyed || this.#linkLost) return;
    if (this.#status === 'logged_in' || this.#status === 'logged_out') this.#setStatus(this.#addresses === null ? 'logged_out' : 'logged_in');
  }
  /** The client's addresses become `now`: `accountsChanged` if they changed, then `hana.ethereum`'s. */
  #take(now: Account | null) {
    if (now?.evm === this.#addresses?.evm && now?.stellar === this.#addresses?.stellar) return;
    this.#addresses = now === null ? null : { ...now };
    this.#events.say('accountsChanged', this.addresses);
  }
  #syncLoading() {
    const next = !this.destroyed && this.#signIn !== null && !this.#signIn.over && this.#signIn.loading;
    if (next === this.#walletLoading) return;
    this.#walletLoading = next;
    this.#events.say('walletLoadingChanged', next);
  }

  /**
   * As the real client's `login()`: signed in, the addresses at once; a sign-in running, the same sign-in (joined: its
   * addresses or its error, each call its own copy); otherwise a new sign-in (see the header).
   */
  login(): Promise<Account> {
    return this.#login('window');
  }
  #login(via: 'window' | 'button'): Promise<Account> {
    if (this.destroyed) return Promise.reject(hanaError(ErrorCode.disconnected));
    if (this.#linkLost && this.#error) return Promise.reject(this.#error);
    if (this.#status === 'logged_in' && this.#addresses) return Promise.resolve({ ...this.#addresses });
    const running = this.#signIn;
    if (running && !running.over) return running.promise.then(a => ({ ...a }));
    let cancel: (e: unknown) => void = () => undefined;
    const cancelled = new Promise<never>((_, reject) => void (cancel = reject));
    const run = { promise: cancelled as Promise<Account>, cancel, loading: false, over: false };
    this.#signIn = run;
    signIns.count++;
    signIns.via.push(via);
    this.#setStatus('logging_in');
    run.promise = Promise.race([this.#runSignIn(run), cancelled]).then(
      a => a,
      (e: unknown) => {
        if (this.#signIn === run) {
          run.over = true;
          this.#signIn = null;
          this.#endEarly('discard');
          if (!this.destroyed && !this.#linkLost) this.#setStatus(this.#addresses ? 'logged_in' : 'logged_out');
          this.#syncLoading();
        }
        throw e;
      },
    );
    run.promise.catch(() => undefined);
    return run.promise.then(a => ({ ...a }));
  }
  /** The sign-in's two steps (the window, then the wallet loading), then the wallet, in the real client's order. */
  async #runSignIn(run: SignInRun): Promise<Account> {
    await nextStep(); // the user in the sign-in window
    if (run.over || this.#signIn !== run) return new Promise<never>(() => undefined);
    run.loading = true; // `loginProgress: chain`: the window closes itself, the wallet loads
    this.#syncLoading();
    await nextStep();
    if (run.over || this.#signIn !== run) return new Promise<never>(() => undefined);
    run.over = true;
    this.#signIn = null;
    localStorage.setItem(SIGNED_IN, chooser.pick);
    const signedIn = ACCOUNTS[chooser.pick];
    this.#clearMark(); // a sign-in the user just finished is newer than any sign-out mark
    this.#hideRestored = false;
    this.#take(signedIn);
    this.#endEarly('confirmed'); // right after the addresses, as the real client
    if (this.ethereum.accounts.join() !== signedIn.evm) {
      this.ethereum.accounts = [signedIn.evm];
      this.ethereum.say('accountsChanged', [signedIn.evm]);
    }
    this.#setStatus('logged_in');
    this.#syncLoading(); // after the addresses and the status, as the real client
    return { ...signedIn };
  }
  /** The approval windows `prepareApproval()` opened: whether each opened waiting for the wallet, and was cancelled. */
  readonly prepared: { waiting: boolean; cancelled: boolean }[] = [];
  /** As the real client's: opens nothing unless signed in or while a sign-in loads the wallet. */
  prepareApproval(): { cancel(): void } {
    if (this.destroyed || (this.#status !== 'logged_in' && !this.#walletLoading)) return { cancel: () => undefined };
    const opened = { waiting: this.#walletLoading, cancelled: false };
    this.prepared.push(opened);
    return { cancel: () => void (opened.cancelled = true) };
  }
  /** Ends a running sign-in, for every call that joined it (`login_cancelled`). */
  cancelLogin(): void {
    this.#signIn?.cancel(hanaError('login_cancelled'));
  }
  /** As the real client's: the wallet's addresses once there is one; never starts a sign-in. */
  walletReady(): Promise<Account> {
    if (this.destroyed) return Promise.reject(hanaError(ErrorCode.disconnected));
    if (this.#linkLost && this.#error) return Promise.reject(this.#error);
    if (this.#status === 'logged_in' && this.#addresses) return Promise.resolve({ ...this.#addresses });
    const running = this.#signIn;
    if (running && !running.over) return running.promise.then(a => ({ ...a }));
    if (this.#status === 'unlocking') return this.ready.then(() => this.walletReady());
    return Promise.reject(hanaError(ErrorCode.unauthorized));
  }
  /**
   * The page loses its link to the vault while the user stays signed in on the device (its frame torn down or failing),
   * as the real client's `#onDisconnect`: `accountsChanged` null (the status still `'logged_in'`), then the status
   * `'error'`, then `hana.ethereum` says `accountsChanged []` and `disconnect`. Nothing more reaches this client.
   */
  loseLink() {
    if (this.destroyed || this.#linkLost) return;
    this.#linkLost = true;
    if (this.#addresses !== null) {
      this.#addresses = null;
      this.#events.say('accountsChanged', null);
    }
    this.#error = hanaError(ErrorCode.disconnected);
    this.#setStatus('error');
    this.#signIn?.cancel(this.#error); // a running sign-in ends with the link
    this.ethereum.loseLink();
    this.frame.hidden = true;
  }
  /** Another tab signed the user out: this tab's session ends too (unless this tab lost its link: it hears nothing). */
  signedOutElsewhere() {
    if (this.#linkLost) return;
    if (this.ethereum.accounts.length) {
      this.ethereum.accounts = [];
      this.ethereum.say('accountsChanged', []);
    }
    this.refresh();
  }

  get eip6963(): Detail {
    return entry as Detail;
  }

  /** How often `logout()` ran. */
  logouts = 0;
  #loggingOut = new Set<Promise<void>>();

  /**
   * Signs the user out on this device; the client's `hana.ethereum` then says `accountsChanged []`, as wallets do. As
   * since 0.7.0, the sign-out mark goes in the page's storage first (a destroyed client marks nothing) and is removed
   * once the device is signed out; a sign-out that fails, or a page that goes first, leaves it for the next client.
   */
  logout(): Promise<void> {
    this.logouts++;
    return this.#signOut(this.destroyed ? null : this.#setMark());
  }
  #signOut(mark: string | null): Promise<void> {
    const run = this.#logout(mark);
    this.#loggingOut.add(run);
    const done = () => this.#loggingOut.delete(run);
    run.then(done, done);
    return run;
  }
  async #logout(mark: string | null) {
    // A sign-out ends a sign-in that is still running, for every call that joined it (`data.reason: 'logout'`).
    this.#signIn?.cancel(hanaError('login_cancelled', undefined, { reason: 'logout' }));
    if (this.destroyed || this.#linkLost) throw disconnected(); // as the real client: its request to the vault fails
    if (logoutDelay.ms > 0) await new Promise(r => setTimeout(r, logoutDelay.ms));
    if (this.destroyed) throw disconnected(); // the page went before the device was signed out: the mark stays
    if (logoutFails.value) throw rpcError(-32603, 'The sign-out failed');
    localStorage.removeItem(SIGNED_IN);
    if (this.ethereum.accounts.length) {
      this.ethereum.accounts = [];
      this.ethereum.say('accountsChanged', []);
    }
    this.refresh();
    for (const other of everyTab) if (other !== this && !other.destroyed) other.signedOutElsewhere();
    this.#clearMarkIf(mark); // the device signed out: the mark has done its work (a later sign-out's stays)
  }
  /** The page-side sign-out mark (the real SDK's SignOutMark): a random token in this page's localStorage. */
  #readMark(): string | null {
    return localStorage.getItem(this.#markKey);
  }
  #setMark(): string {
    const token = crypto.randomUUID().replaceAll('-', '');
    localStorage.setItem(this.#markKey, token);
    return token;
  }
  #clearMarkIf(token: string | null) {
    if (token !== null && localStorage.getItem(this.#markKey) === token) localStorage.removeItem(this.#markKey);
  }
  #clearMark() {
    localStorage.removeItem(this.#markKey);
  }
  /** True while a sign-out of this client is in flight (a vault-reported sign-in then leaves the mark alone). */
  get signingOut() {
    return this.#loggingOut.size > 0;
  }
  /** Another tab's sign-in with new addresses is newer than a mark an earlier page left (not while signing out here). */
  clearMarkForNewSignIn() {
    if (!this.signingOut) this.#clearMark();
  }
  #signingOut(): Promise<void> | null {
    return this.#loggingOut.size === 0 ? null : Promise.allSettled([...this.#loggingOut]).then(() => undefined);
  }

  destroy() {
    if (this.destroyed) return;
    this.#signIn?.cancel(hanaError(ErrorCode.disconnected));
    // As the real client: its vault connection ends first, and with it the addresses (`accountsChanged` null).
    if (this.#addresses !== null) {
      this.#addresses = null;
      this.#events.say('accountsChanged', null);
    }
    this.destroyed = true;
    const others = live();
    entry?.provider.bind(others[others.length - 1]?.ethereum ?? null);
    this.ethereum.retire();
    if (others.length === 0) window.removeEventListener('eip6963:requestProvider', answer);
    this.frame.remove();
    everyTab.delete(this);
    this.#events.removeAllListeners();
  }
}

/** Set to make the next client's `ready` reject, as the real one does when the page's address isn't registered. */
export const failNextStart = { value: false };

export const clients: FakeClient[] = [];
export const live = () => clients.filter(c => !c.destroyed);

export function createHana(config: { publishableKey: string }) {
  return new FakeClient(config);
}

export const JOURNEAR_PASSPORT_MODULE_ID = 'journear-passport';

/** The Stellar Wallets Kit module, as `HanaIdModule` shapes it (stellar-wallets-kit.d.ts). */
export class HanaIdModule {
  readonly moduleType = 'HOT_WALLET';
  readonly productId: string;
  readonly productName = NAME;
  readonly productUrl = 'https://example.invalid';
  readonly productIcon = 'data:image/svg+xml,<svg/>';
  constructor(
    readonly client: FakeClient,
    options: { productId?: string } = {},
  ) {
    this.productId = options.productId ?? 'hana-id';
  }
  async isAvailable() {
    if (isAvailableFails.value) {
      isAvailableFails.value = false;
      if (isAvailableFails.ms > 0) await new Promise(r => setTimeout(r, isAvailableFails.ms));
      throw new Error('isAvailable failed');
    }
    return !this.client.destroyed;
  }
  /** Signed out: the sign-in window first, as the SDK's `hana.stellar.getAddress()`. */
  async getAddress() {
    if (this.client.destroyed || this.client.linkLost) throw new Error('The Journear Passport vault is disconnected');
    const signedInAs = account();
    if (signedInAs === null) return { address: (await this.client.login()).stellar }; // a sign-in, or joins one
    this.client.refresh();
    return { address: signedInAs.stellar };
  }
  async signTransaction(): Promise<never> {
    throw new Error('not in tests');
  }
  async signAuthEntry(): Promise<never> {
    throw new Error('not in tests');
  }
  /** Signed out: the vault's "Not logged in" (4100), in the Stellar Wallets Kit's error shape. */
  async signMessage(message: string) {
    // The link lost: the SDK's module turns the vault's 4900 into the Stellar Wallets Kit's shape (toSwkError).
    if (this.client.linkLost) throw { code: 4900, message: 'The Journear Passport vault is disconnected' };
    const signedInAs = account();
    if (signedInAs === null) throw { code: 4100, message: NOT_LOGGED_IN, ext: ['unauthorized'] };
    return { signedMessage: `signed:${message}`, signerAddress: signedInAs.stellar };
  }
  async getNetwork() {
    return { network: 'TESTNET', networkPassphrase: 'Test SDF Network ; September 2015' };
  }
  /** As the SDK's module: `hana.logout()`. */
  disconnect() {
    return this.client.logout();
  }
}

/**
 * The user signs in with another account in another tab of the site: every tab moves to that session, its addresses
 * arriving with no null in between (the real vault adopts the newer sign-in).
 */
export function signInElsewhere(pick: 'a' | 'b') {
  localStorage.setItem(SIGNED_IN, pick);
  for (const c of everyTab) {
    if (c.destroyed || c.linkLost) continue;
    const evm = ACCOUNTS[pick].evm;
    if (c.addresses?.evm !== evm) c.clearMarkForNewSignIn();
    if (c.ethereum.accounts.join() !== evm) {
      c.ethereum.accounts = [evm];
      c.ethereum.say('accountsChanged', [evm]);
    }
    c.refresh();
  }
}

/** True while the user is signed in on this device (what the real vault keeps in its own storage). */
export const isSignedIn = signedIn;
