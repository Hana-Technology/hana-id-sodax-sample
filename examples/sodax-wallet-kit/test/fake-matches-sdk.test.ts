// The stand-in SDK (test/fake-hana.ts) against the real one: the same requests go to the stand-in's `hana.ethereum` and
// to the vendored SDK's own EIP-1193 provider (`HanaEthereumProvider` in @hana-id/web's dist/lib/client/ethereum.js,
// given a small stand-in for its client), and must get the same answers and sign out the same number of times. So the
// kit tests, which run on the stand-in, can't drift from what the SDK in ../../vendor/ really answers. The last block
// does the same for the order of the client's own events on a lost link and a sign-out, on the SDK's real client.
// (`@hana-id/web` itself is the stand-in in these tests, an alias in vitest.config.ts: the real file is imported by path.)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HanaEthereumProvider } from '../node_modules/@hana-id/web/dist/lib/client/ethereum.js';
import * as fake from './fake-hana.ts';
import type { HanaClient as RealClient } from '../node_modules/@hana-id/web/dist/lib/client/client.js';

type Outcome = { value: unknown } | { code: unknown };
const outcome = (p: Promise<unknown>): Promise<Outcome> =>
  p.then(
    value => ({ value }),
    (e: { code?: unknown }) => ({ code: e?.code }),
  );

/** The real provider, with a client that is signed in until a sign-out (which can be made slow). */
function realProvider() {
  const state = { signedIn: true, logouts: 0, logins: 0, logoutMs: 0 };
  const host = {
    evmAddress: () => (state.signedIn ? fake.ADDRESS : null),
    login: async () => {
      state.logins++;
      state.signedIn = true;
      return { evm: fake.ADDRESS, stellar: fake.STELLAR_ADDRESS };
    },
    logout: async () => {
      state.logouts++;
      if (state.logoutMs) await new Promise(r => setTimeout(r, state.logoutMs));
      state.signedIn = false;
    },
    signingOut: () => null,
    request: async (method: string) => {
      if (method === 'eth_accounts') return state.signedIn ? [fake.ADDRESS] : [];
      throw new Error(`not in this test: ${method}`);
    },
    fetch: async () => {
      throw new Error('no network in this test');
    },
  };
  const provider = new HanaEthereumProvider(host as never, { chains: [{ id: 84532, rpcUrl: 'http://127.0.0.1:1' }], defaultChainId: 84532 });
  return { provider, state };
}

/** The stand-in's provider, signed in with account A. */
async function fakeProvider() {
  localStorage.setItem('fake-hana.signed-in', 'a');
  const hana = fake.createHana({ publishableKey: 'pk_test_fake' });
  await hana.ready;
  return hana;
}

const REVOKE_CASES: [string, unknown][] = [
  ['[{ eth_accounts: {} }]', [{ eth_accounts: {} }]],
  ['[{ eth_accounts: { caveats } }]', [{ eth_accounts: { caveats: [] } }]],
  ['[{ eth_accounts: {}, other: {} }]', [{ eth_accounts: {}, other: {} }]],
  ['[{ other: {} }]', [{ other: {} }]],
  ['no params', undefined],
  ['[]', []],
  ['[{}]', [{}]],
  ['[{ eth_accounts: true }]', [{ eth_accounts: true }]],
  ["[{ '': {} }]", [{ '': {} }]],
  ['two objects', [{ eth_accounts: {} }, {}]],
  ['an object, not a list', { eth_accounts: {} }],
  ['[null]', [null]],
  ['[[]]', [[]]],
];

beforeEach(() => {
  localStorage.clear();
  fake.logoutDelay.ms = 0;
});
afterEach(() => {
  for (const c of fake.live()) c.destroy();
});

describe('the stand-in SDK answers as the vendored SDK does', () => {
  it.each(REVOKE_CASES)('wallet_revokePermissions %s: the same answer, the same sign-outs', async (_name, params) => {
    const real = realProvider();
    const stand = await fakeProvider();
    const args = params === undefined ? { method: 'wallet_revokePermissions' } : { method: 'wallet_revokePermissions', params };
    const [a, b] = [await outcome(real.provider.request(args as never)), await outcome(stand.ethereum.request(args))];
    expect(b).toEqual(a);
    expect(stand.logouts).toBe(real.state.logouts);
    expect(fake.isSignedIn()).toBe(real.state.signedIn);
  });

  it('two revokes at once: one sign-out, both null', async () => {
    const real = realProvider();
    const stand = await fakeProvider();
    const revoke = { method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] };
    const a = await Promise.all([outcome(real.provider.request(revoke)), outcome(real.provider.request(revoke))]);
    const b = await Promise.all([outcome(stand.ethereum.request(revoke)), outcome(stand.ethereum.request(revoke))]);
    expect(b).toEqual(a);
    expect(a).toEqual([{ value: null }, { value: null }]);
    expect(stand.logouts).toBe(real.state.logouts);
    expect(real.state.logouts).toBe(1);
  });

  it.each(['wallet_requestPermissions', 'wallet_getPermissions'])('%s: the same refusal', async method => {
    const real = realProvider();
    const stand = await fakeProvider();
    const args = { method, params: [{ eth_accounts: {} }] };
    const [a, b] = [await outcome(real.provider.request(args)), await outcome(stand.ethereum.request(args))];
    expect(b).toEqual(a);
    expect(a).toEqual({ code: 4200 });
  });

  it('account requests during a slow sign-out wait for it, then answer signed out', async () => {
    const real = realProvider();
    const stand = await fakeProvider();
    real.state.logoutMs = 300;
    fake.logoutDelay.ms = 300;
    const revoke = { method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] };
    const accounts = { method: 'eth_accounts' };
    void real.provider.request(revoke);
    void stand.ethereum.request(revoke);
    const [a, b] = [await outcome(real.provider.request(accounts)), await outcome(stand.ethereum.request(accounts))];
    expect(b).toEqual(a);
    expect(a).toEqual({ value: [] });
  });

  it('eth_requestAccounts after the sign-out: both sign in again', async () => {
    const real = realProvider();
    const stand = await fakeProvider();
    const revoke = { method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] };
    await real.provider.request(revoke);
    await stand.ethereum.request(revoke);
    const before = fake.signIns.count;
    const [a, b] = [
      await outcome(real.provider.request({ method: 'eth_requestAccounts' })),
      await outcome(stand.ethereum.request({ method: 'eth_requestAccounts' })),
    ];
    expect(b).toEqual(a);
    expect(real.state.logins).toBe(1);
    expect(fake.signIns.count - before).toBe(1);
  });
});

// What the add-on reads to tell a lost link from a sign-out (src/journear/index.tsx `signedOut`): in both, the client
// says `accountsChanged` null while its status is still `'logged_in'`, and then, in the same call, sets the status:
// `'error'` for a lost link (with `hana.error`, whose `userMessage` the add-on passes on), `'logged_out'` for a sign-out.
// Checked here on the vendored SDK's real client (dist/lib/client/client.js), driven through a stand-in for its vault
// frame and port, and on the stand-in SDK, so test/two-tabs.test.tsx can rely on the stand-in's `loseLink()`.
type Step = [event: string, value: unknown, statusThen: string];
const LIVE = { stellar: fake.STELLAR_ADDRESS, evm: fake.ADDRESS };

/** The vendored SDK's real client, signed in, with a stand-in vault behind a stand-in frame. */
async function realClient() {
  const { HanaClient } = await import('../node_modules/@hana-id/web/dist/lib/client/client.js');
  const loads: (() => void)[] = [];
  let vault: MessagePort | undefined;
  const say = (event: string, data?: unknown) => vault?.postMessage(data === undefined ? { v: 1, event } : { v: 1, event, data });
  // The vault's side of the port: a sign-out says `accountsChanged` null first, then answers (as the real vault does).
  const answer = (m: { id: string; method: string }) => {
    if (m.method !== 'hana_logout') return;
    say('accountsChanged', { addresses: null });
    vault?.postMessage({ v: 1, id: m.id, result: null });
  };
  const frame = {
    name: '',
    title: '',
    src: '',
    hidden: true,
    style: { setProperty: () => undefined },
    addEventListener: (type: string, f: () => void) => void (type === 'load' && loads.push(f)),
    remove: () => undefined,
    contentWindow: {
      postMessage: (_m: unknown, _origin: string, ports: MessagePort[]) => {
        vault = ports[0];
        if (vault) vault.onmessage = e => answer(e.data as { id: string; method: string });
      },
    },
  };
  const doc = { body: { append: () => undefined }, createElement: () => frame, addEventListener: () => undefined, removeEventListener: () => undefined };
  const client = new HanaClient(
    { publishableKey: 'pk_test_aaaaaaaaaaaaaaaaaaaa', environment: 'sandbox-dev', stellar: { networkPassphrase: 'Test SDF Network ; September 2015' } },
    { win: { document: doc, location: { origin: 'http://localhost:5173' } } as never, origins: { vaultOrigin: 'https://vault.invalid', authOrigin: 'https://auth.invalid' }, fetch: (() => Promise.reject(new Error('no network'))) as never },
  );
  const load = () => loads.forEach(f => f());
  load(); // the frame loads: the client sends its hello with the port
  say('ready', { status: 'logged_in', persistence: 'session', addresses: LIVE, expiresAtMs: Date.now() + 3_600_000 });
  await client.ready;
  return { client, say, load };
}

/** Records the two events the add-on reads, each with the status at that moment. */
function record(client: Pick<RealClient, 'on' | 'status'>): Step[] {
  const steps: Step[] = [];
  client.on('accountsChanged', a => void steps.push(['accountsChanged', a, client.status]));
  client.on('statusChanged', s => void steps.push(['statusChanged', s, client.status]));
  return steps;
}
const tick = () => new Promise(r => setTimeout(r, 20));
const LOST_LINK: Step[] = [['accountsChanged', null, 'logged_in'], ['statusChanged', 'error', 'error']];
const SIGNED_OUT: Step[] = [['accountsChanged', null, 'logged_in'], ['statusChanged', 'logged_out', 'logged_out']];

describe('a lost link and a sign-out, on the real client and on the stand-in (SDK 0.5.2)', () => {
  it('a lost link (the frame replaced): accountsChanged null, then the status "error", with the SDK\'s plain sentence', async () => {
    const real = await realClient();
    const steps = record(real.client);
    real.load(); // a second load: the vault's document was replaced, the port is dead
    expect(steps).toEqual(LOST_LINK);
    expect(real.client.addresses).toBeNull();
    expect(real.client.error?.userMessage).toBe('The connection to Journear Passport was lost. Reload the page and try again.');

    const stand = await fakeProvider();
    const standSteps = record(stand as never);
    stand.loseLink();
    expect(standSteps).toEqual(steps);
    expect(stand.error?.userMessage).toBe(real.client.error?.userMessage);
    real.client.destroy();
  });

  it("this page's logout(): accountsChanged null, then the status \"logged_out\"", async () => {
    const real = await realClient();
    const steps = record(real.client);
    await real.client.logout();
    expect(steps).toEqual(SIGNED_OUT);

    const stand = await fakeProvider();
    const standSteps = record(stand as never);
    await stand.logout();
    expect(standSteps).toEqual(steps);
    real.client.destroy();
  });

  it.each([
    ['a sign-out the vault reports (another tab)', 'accountsChanged', { addresses: null }],
    ["another tab's logout as a disconnect with no reason", 'disconnect', { code: 4900 }],
    ['the session expired', 'sessionExpired', undefined],
  ])('%s: accountsChanged null, then the status "logged_out"', async (_name, event, data) => {
    const real = await realClient();
    const steps = record(real.client);
    real.say(event, data);
    await tick();
    expect(steps).toEqual(SIGNED_OUT);
    real.client.destroy();
  });

  it('destroy() (the switch turned off): accountsChanged null, and the status unchanged', async () => {
    const real = await realClient();
    const steps = record(real.client);
    real.client.destroy();
    expect(steps).toEqual([['accountsChanged', null, 'logged_in']]);
  });
});
