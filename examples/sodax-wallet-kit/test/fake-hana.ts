// A stand-in for Journear Passport's SDK (`@hana-id/web` 0.5.0) in tests: no network, no sign-in window. It keeps
// what the add-on and the kit rely on, as the real `createHana()` does it (dist/lib/client/client.js, ethereum.js):
// - construction adds a hidden iframe and announces the EIP-1193 provider over EIP-6963 at once, with a FRESH v4
//   uuid per client, and again on every `eip6963:requestProvider`;
// - `ready` resolves once the hidden frame is up;
// - `destroy()` removes the frame and the requestProvider listener; later requests reject with 4900.
// Every client the test creates is kept in `clients`, so a test can count the live ones.

export const RDNS = 'dev.workers.tingtc.hana-id-auth-sandbox-dev';
export const NAME = 'Journear Passport';
export const ADDRESS = '0x1111111111111111111111111111111111111111';
export const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';

type Listener = (...args: unknown[]) => void;

// Counts how often this module is evaluated: in a test that reloads the page (`vi.resetModules()`), a load of the
// add-on that never imports the SDK leaves it unchanged.
const g = globalThis as { __fakeHanaLoads?: number };
g.__fakeHanaLoads = (g.__fakeHanaLoads ?? 0) + 1;

// The user's sign-in on this device, which the real vault remembers across page loads (in its own storage).
const SIGNED_IN = 'fake-hana.signed-in';
const signedIn = () => localStorage.getItem(SIGNED_IN) === '1';

class FakeProvider {
  #listeners = new Map<string, Set<Listener>>();
  #connected = false;
  destroyed = false;
  readonly calls: string[] = [];

  async request({ method }: { method: string; params?: unknown }): Promise<unknown> {
    this.calls.push(method);
    if (this.destroyed) throw Object.assign(new Error('The Journear Passport vault is disconnected'), { code: 4900 });
    switch (method) {
      case 'eth_requestAccounts':
        this.#connected = true;
        localStorage.setItem(SIGNED_IN, '1');
        return [ADDRESS];
      case 'wallet_requestPermissions':
        this.#connected = true;
        localStorage.setItem(SIGNED_IN, '1');
        return [{ parentCapability: 'eth_accounts' }];
      case 'eth_accounts':
        return this.#connected || signedIn() ? [ADDRESS] : [];
      case 'eth_chainId':
        return '0x14a34'; // 84532, Base Sepolia
      case 'personal_sign':
        return `0x${'ab'.repeat(65)}`;
      default:
        throw Object.assign(new Error(`unsupported: ${method}`), { code: 4200 });
    }
  }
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
}

export class FakeClient {
  readonly ethereum = new FakeProvider();
  readonly ready: Promise<void>;
  readonly frame: HTMLIFrameElement;
  readonly uuid = crypto.randomUUID();
  destroyed = false;
  #announce: () => void;

  constructor(readonly config: { publishableKey: string }) {
    this.frame = document.createElement('iframe');
    this.frame.name = `hana-vault-${Math.random().toString(16).slice(2)}`;
    this.frame.style.display = 'none';
    this.frame.srcdoc = ''; // happy-dom loads no page for it (the real frame loads Journear Passport's vault)
    document.body.appendChild(this.frame);
    this.ready = failNextStart.value
      ? Promise.reject(Object.assign(new Error('This web address is not registered for the app'), { code: 'origin_not_allowed' }))
      : Promise.resolve();
    this.ready.catch(() => undefined);
    const info = Object.freeze({ uuid: this.uuid, name: NAME, icon: 'data:image/svg+xml,<svg/>', rdns: RDNS });
    const detail = Object.freeze({ info, provider: this.ethereum });
    this.#announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
    window.addEventListener('eip6963:requestProvider', this.#announce);
    this.#announce();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ethereum.destroyed = true;
    window.removeEventListener('eip6963:requestProvider', this.#announce);
    this.frame.remove();
    this.ethereum.removeAllListeners();
  }
}

/** Set to make the next client's `ready` reject, as the real one does when the page's address isn't registered. */
export const failNextStart = { value: false };

export const clients: FakeClient[] = [];
export const live = () => clients.filter(c => !c.destroyed);

export function createHana(config: { publishableKey: string }) {
  const c = new FakeClient(config);
  clients.push(c);
  return c;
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
  async disconnect() {}
}
