// A stand-in for Journear Passport's SDK (`@hana-id/web` 0.5.2, hana-id @ 86a01236) in tests: no network, no
// real sign-in window. It keeps what the add-on and the kit rely on, as the real SDK does it (dist/lib/client/client.js,
// ethereum.js, stellar-wallets-kit.js; the partner guide's "Turning the wallet off and on" and the 0.5.1 and 0.5.2
// release notes):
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
// - a sign-in (`eth_requestAccounts`, or the Stellar module's `getAddress()`, while signed out) is the sign-in window,
//   where Google's account chooser lets the user pick an account: `chooser.pick` says which, `signIns` counts them.
//   After waiting for a sign-out, the browser no longer lets the window open from the click, so the sign-in goes
//   through Journear Passport's in-page "Sign in with Journear Passport" button instead (`signIns.via` says which);
//   `wallet_requestPermissions` is 4200, as in the real SDK, so wagmi goes on to `eth_requestAccounts`;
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
//   vendored SDK's real client through the same cases and checks this order;
// - other tabs: a sign-out ends the session in every tab of the site (the real vault broadcasts it to the app's other
//   tabs, whose clients then say `accountsChanged` null and their `hana.ethereum` `accountsChanged []`). A test that
//   opens two "tabs" loads one copy of this module per tab (`vi.resetModules()`); the copies find each other through
//   `globalThis`. All tabs share one window here, which real tabs don't: a tab's EIP-6963 entry answers
//   `eip6963:requestProvider` only while `globalThis.__fakeHanaTab` names that tab (see `tab` below), so a tab loaded
//   later doesn't pick up an earlier tab's wallet.
// Every client the test creates is kept in `clients`, so a test can count the live ones.

// The SDK's own error (and so its own `userMessage` wording), by path: `@hana-id/web` is this file in tests.
import { ErrorCode } from '@hana-id/core';
import { type HanaError, hanaError } from '../node_modules/@hana-id/web/dist/lib/client/errors.js';

type Status = 'unlocking' | 'logged_out' | 'logged_in' | 'error';

export const RDNS = 'dev.workers.tingtc.hana-id-auth-sandbox-dev';
export const NAME = 'Journear Passport';
export const ADDRESS = '0x1111111111111111111111111111111111111111';
export const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';
const CHAIN = '0x14a34'; // 84532, Base Sepolia
export const TURNED_OFF = 'Journear Passport is turned off on this page.';
export const NOT_LOGGED_IN = 'Not logged in';
/** How long account requests wait for a sign-out in flight, at most (the SDK's SIGN_OUT_WAIT_MS). */
const SIGN_OUT_WAIT_MS = 5_000;

// Two Google accounts, each with its own wallets. The sign-in window shows Google's account chooser; the user picks one.
type Account = { evm: string; stellar: string };
export const ACCOUNT_A: Account = { evm: ADDRESS, stellar: STELLAR_ADDRESS };
export const ACCOUNT_B: Account = {
  evm: '0x2222222222222222222222222222222222222222',
  stellar: 'GARCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCEIRCFRVX',
};
const ACCOUNTS: Record<'a' | 'b', Account> = { a: ACCOUNT_A, b: ACCOUNT_B };
/** Which account the user picks in Google's account chooser at the next sign-in window. */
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
/** A sign-in: Google's account chooser, then the account the user picked. */
function signIn(via: 'window' | 'button' = 'window'): Account {
  signIns.count++;
  signIns.via.push(via);
  localStorage.setItem(SIGNED_IN, chooser.pick);
  return ACCOUNTS[chooser.pick];
}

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
  logout(): Promise<void>;
  /** The client's sign-outs in flight, settling when they have; null when none. */
  signingOut(): Promise<void> | null;
  /** The client takes the device's sign-in as it is now (after a sign-in). */
  refresh(): void;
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
        const evm = (account() ?? signIn(waited ? 'button' : 'window')).evm;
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
  ready() {
    if (this.retired) return;
    this.connected = true;
    this.say('connect', { chainId: CHAIN });
    const signedInAs = account();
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

export class FakeClient {
  readonly ethereum = new FakeEthereum({ logout: () => this.logout(), signingOut: () => this.#signingOut(), refresh: () => this.refresh() });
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
    const fail = failNextStart.value;
    failNextStart.value = false;
    this.ready = fail
      ? Promise.reject(Object.assign(new Error('This web address is not registered for the app'), { code: 'origin_not_allowed' }))
      : Promise.resolve().then(() => {
          this.ethereum.ready();
          this.refresh();
        });
    this.ready.catch(() => undefined);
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
  on(event: 'accountsChanged', f: (addresses: Account | null) => void): this;
  on(event: 'statusChanged', f: (status: Status) => void): this;
  on(event: string, f: (arg: never) => void): this {
    this.#events.on(event, f as Listener);
    return this;
  }
  off(event: 'accountsChanged' | 'statusChanged', f: (arg: never) => void): this {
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
    const now = account();
    if (now?.evm !== this.#addresses?.evm || now?.stellar !== this.#addresses?.stellar) {
      this.#addresses = now === null ? null : { ...now };
      this.#events.say('accountsChanged', this.addresses);
    }
    // The status follows the event, as in the real client.
    if (!this.destroyed && !this.#linkLost) this.#setStatus(this.#addresses === null ? 'logged_out' : 'logged_in');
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

  /** Signs the user out on this device; the client's `hana.ethereum` then says `accountsChanged []`, as wallets do. */
  logout(): Promise<void> {
    this.logouts++;
    const run = this.#logout();
    this.#loggingOut.add(run);
    const done = () => this.#loggingOut.delete(run);
    run.then(done, done);
    return run;
  }
  async #logout() {
    if (this.#linkLost) throw disconnected(); // as the real client: its request to the vault fails
    if (logoutDelay.ms > 0) await new Promise(r => setTimeout(r, logoutDelay.ms));
    if (logoutFails.value) throw rpcError(-32603, 'The sign-out failed');
    localStorage.removeItem(SIGNED_IN);
    if (this.ethereum.accounts.length) {
      this.ethereum.accounts = [];
      this.ethereum.say('accountsChanged', []);
    }
    this.refresh();
    for (const other of everyTab) if (other !== this && !other.destroyed) other.signedOutElsewhere();
  }
  #signingOut(): Promise<void> | null {
    return this.#loggingOut.size === 0 ? null : Promise.allSettled([...this.#loggingOut]).then(() => undefined);
  }

  destroy() {
    if (this.destroyed) return;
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
    const address = (account() ?? signIn()).stellar;
    this.client.refresh();
    return { address };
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
    if (c.ethereum.accounts.join() !== evm) {
      c.ethereum.accounts = [evm];
      c.ethereum.say('accountsChanged', [evm]);
    }
    c.refresh();
  }
}

/** True while the user is signed in on this device (what the real vault keeps in its own storage). */
export const isSignedIn = signedIn;
