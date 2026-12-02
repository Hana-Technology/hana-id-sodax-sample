// A stand-in for Journear Passport's SDK (`@hana-id/web` 0.5.0, hana-id `next` @ 27d5ac45) in tests: no network, no
// sign-in window. It keeps what the add-on and the kit rely on, as the real SDK does it (dist/lib/client/client.js,
// ethereum.js; the partner guide's "Turning the wallet off and on", decision D936):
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
//   Stellar Wallets Kit module's `disconnect()` is `hana.logout()`.
// Every client the test creates is kept in `clients`, so a test can count the live ones.

export const RDNS = 'dev.workers.tingtc.hana-id-auth-sandbox-dev';
export const NAME = 'Journear Passport';
export const ADDRESS = '0x1111111111111111111111111111111111111111';
export const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';
const CHAIN = '0x14a34'; // 84532, Base Sepolia
export const TURNED_OFF = 'Journear Passport is turned off on this page.';

type Listener = (...args: unknown[]) => void;

// Counts how often this module is evaluated: in a test that reloads the page (`vi.resetModules()`), a load of the
// add-on that never imports the SDK leaves it unchanged.
const g = globalThis as { __fakeHanaLoads?: number };
g.__fakeHanaLoads = (g.__fakeHanaLoads ?? 0) + 1;

// The user's sign-in on this device, which the real vault remembers across page loads (in its own storage).
const SIGNED_IN = 'fake-hana.signed-in';
const signedIn = () => localStorage.getItem(SIGNED_IN) === '1';

const rpcError = (code: number, message: string) => Object.assign(new Error(message), { code });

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

/** A client's own `hana.ethereum`. */
class FakeEthereum extends Emitter {
  accounts: string[] = [];
  connected = false;
  retired = false;
  readonly calls: string[] = [];
  /** The page's entry, told of every event before the public listeners (the real SDK's module-private sink). */
  sink: ((event: string, args: unknown[]) => void) | null = null;

  say(event: string, ...args: unknown[]) {
    this.sink?.(event, args);
    this.emit(event, ...args);
  }
  async request({ method }: { method: string; params?: unknown }): Promise<unknown> {
    this.calls.push(method);
    if (this.retired) throw rpcError(4900, 'The Journear Passport vault is disconnected');
    switch (method) {
      case 'eth_requestAccounts':
      case 'wallet_requestPermissions':
        localStorage.setItem(SIGNED_IN, '1');
        if (this.accounts.length === 0) {
          this.accounts = [ADDRESS];
          this.say('accountsChanged', [ADDRESS]);
        }
        return method === 'eth_requestAccounts' ? [ADDRESS] : [{ parentCapability: 'eth_accounts' }];
      case 'eth_accounts':
        return [...this.accounts];
      case 'eth_chainId':
        return CHAIN;
      case 'personal_sign':
        return `0x${'ab'.repeat(65)}`;
      default:
        throw rpcError(4200, `unsupported: ${method}`);
    }
  }
  ready() {
    if (this.retired) return;
    this.connected = true;
    this.say('connect', { chainId: CHAIN });
    if (signedIn()) {
      this.accounts = [ADDRESS];
      this.say('accountsChanged', [ADDRESS]);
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

export class FakeClient {
  readonly ethereum = new FakeEthereum();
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
    if (live().length === 0) window.addEventListener('eip6963:requestProvider', announce);
    clients.push(this);
    entry.provider.bind(this.ethereum);
    announce();
    const fail = failNextStart.value;
    failNextStart.value = false;
    this.ready = fail
      ? Promise.reject(Object.assign(new Error('This web address is not registered for the app'), { code: 'origin_not_allowed' }))
      : Promise.resolve().then(() => this.ethereum.ready());
    this.ready.catch(() => undefined);
  }

  get eip6963(): Detail {
    return entry as Detail;
  }

  /** How often `logout()` ran. */
  logouts = 0;

  /** Signs the user out on this device; the client's `hana.ethereum` then says `accountsChanged []`, as wallets do. */
  async logout() {
    this.logouts++;
    localStorage.removeItem(SIGNED_IN);
    if (this.ethereum.accounts.length) {
      this.ethereum.accounts = [];
      this.ethereum.say('accountsChanged', []);
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    const others = live();
    entry?.provider.bind(others[others.length - 1]?.ethereum ?? null);
    this.ethereum.retire();
    if (others.length === 0) window.removeEventListener('eip6963:requestProvider', announce);
    this.frame.remove();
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
    return !this.client.destroyed;
  }
  async getAddress() {
    if (this.client.destroyed) throw new Error('The Journear Passport vault is disconnected');
    localStorage.setItem(SIGNED_IN, '1');
    return { address: STELLAR_ADDRESS };
  }
  async signTransaction(): Promise<never> {
    throw new Error('not in tests');
  }
  async signAuthEntry(): Promise<never> {
    throw new Error('not in tests');
  }
  async signMessage(message: string) {
    return { signedMessage: `signed:${message}`, signerAddress: STELLAR_ADDRESS };
  }
  async getNetwork() {
    return { network: 'TESTNET', networkPassphrase: 'Test SDF Network ; September 2015' };
  }
  /** As the SDK's module: `hana.logout()`. */
  disconnect() {
    return this.client.logout();
  }
}

/** True while the user is signed in on this device (what the real vault keeps in its own storage). */
export const isSignedIn = signedIn;
