// The stand-in SDK (test/fake-hana.ts) against the real one: the same requests go to the stand-in's `hana.ethereum` and
// to the vendored SDK's own EIP-1193 provider (`HanaEthereumProvider` in @hana-id/web's dist/lib/client/ethereum.js,
// given a small stand-in for its client), and must get the same answers and sign out the same number of times. So the
// kit tests, which run on the stand-in, can't drift from what the SDK in ../../vendor/ really answers. The last blocks
// do the same for the order of the client's own events on the SDK's real client: a lost link and a sign-out, and the
// 0.7.0 sign-in (a repeat login() joins the running one; `walletLoading`) and sign-out mark.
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

/** A page's localStorage of its own (the real client's sign-out mark goes there), apart from the stand-in's. */
function pageStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  };
}

/**
 * The vendored SDK's real client, with a stand-in vault behind a stand-in frame: signed in unless `signedIn` is false.
 * `holdLogout`: the vault never answers a sign-out (the page goes away first). `asked` lists what the vault was asked,
 * in order; `finishLogin()` ends a sign-in as the real vault does (`done`, `accountsChanged`, then the answer).
 */
async function realClient(
  o: { signedIn?: boolean; storage?: ReturnType<typeof pageStorage>; holdLogout?: boolean; watch?: (client: RealClient) => void } = {},
) {
  const { HanaClient } = await import('../node_modules/@hana-id/web/dist/lib/client/client.js');
  const loads: (() => void)[] = [];
  let vault: MessagePort | undefined;
  const asked: string[] = [];
  let loginId: string | null = null;
  const say = (event: string, data?: unknown) => vault?.postMessage(data === undefined ? { v: 1, event } : { v: 1, event, data });
  const reply = (id: string, result: unknown) => vault?.postMessage({ v: 1, id, result });
  // The vault's side of the port: a sign-out says `accountsChanged` null first, then answers (as the real vault does).
  const answer = (m: { id: string; method: string }) => {
    asked.push(m.method);
    if (m.method === 'hana_logout' && !o.holdLogout) {
      say('accountsChanged', { addresses: null });
      reply(m.id, null);
    } else if (m.method === 'hana_login') loginId = m.id;
    else if (m.method === 'hana_signinNudge') reply(m.id, { loading: true });
  };
  const finishLogin = () => {
    say('loginProgress', { stage: 'done' });
    say('accountsChanged', { addresses: LIVE });
    if (loginId) reply(loginId, { addresses: LIVE, persistence: 'session', expiresAtMs: Date.now() + 3_600_000 });
  };
  // The sign-in window the client opens in the click (one per sign-in), and how often it was brought to the front.
  const windows: { closed: boolean; focused: number; focus: () => void; close: () => void }[] = [];
  const open = () => {
    const w = { closed: false, focused: 0, focus: () => void w.focused++, close: () => void (w.closed = true) };
    windows.push(w);
    return w;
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
  // Since 0.7.0 the client also adds a hidden status element for screen readers (`announce`) beside its frame.
  const element = () => ({ setAttribute: () => undefined, style: { setProperty: () => undefined }, textContent: '', remove: () => undefined });
  const doc = {
    body: { append: () => undefined },
    createElement: (tag: string) => (tag === 'iframe' ? frame : element()),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const win = {
    document: doc,
    location: { origin: 'http://localhost:5173' },
    localStorage: o.storage,
    navigator: { userActivation: { isActive: true } }, // in the user's click
    open,
  };
  const client = new HanaClient(
    { publishableKey: 'pk_test_aaaaaaaaaaaaaaaaaaaa', environment: 'sandbox-dev', stellar: { networkPassphrase: 'Test SDF Network ; September 2015' } },
    { win: win as never, origins: { vaultOrigin: 'https://vault.invalid', authOrigin: 'https://auth.invalid' }, fetch: (() => Promise.reject(new Error('no network'))) as never },
  );
  o.watch?.(client); // listeners from the start, before `ready`
  const load = () => loads.forEach(f => f());
  load(); // the frame loads: the client sends its hello with the port
  say(
    'ready',
    o.signedIn === false
      ? { status: 'logged_out', persistence: 'session' }
      : { status: 'logged_in', persistence: 'session', addresses: LIVE, expiresAtMs: Date.now() + 3_600_000 },
  );
  await client.ready;
  return { client, say, load, asked, finishLogin, windows };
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

describe('a lost link and a sign-out, on the real client and on the stand-in (SDK 0.5.2 on)', () => {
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

// SDK 0.7.0 (D1009, D1020). The add-on and the kit's Connect buttons go through the client's sign-in (wagmi's
// `eth_requestAccounts`, the Stellar module's `getAddress()`), so a second Connect while a sign-in runs must join it on
// the stand-in as on the real client, with the same events in the same order. Recorded: the client's own events with
// the status and `walletLoading` at that moment, and `hana.ethereum`'s `accountsChanged`.
type Step07 = [event: string, value: unknown, status: string, walletLoading?: boolean];
function record07(client: { on: (e: never, f: never) => unknown; status: string; walletLoading: boolean; ethereum: { on: (e: never, f: never) => unknown } }): Step07[] {
  const steps: Step07[] = [];
  for (const event of ['accountsChanged', 'statusChanged', 'walletLoadingChanged'])
    client.on(event as never, ((v: unknown) => void steps.push([event, v, client.status, client.walletLoading])) as never);
  client.ethereum.on('accountsChanged' as never, ((a: unknown) => void steps.push(['ethereum accountsChanged', a, client.status])) as never);
  return steps;
}
const SIGN_IN: Step07[] = [
  ['statusChanged', 'logging_in', 'logging_in', false],
  ['walletLoadingChanged', true, 'logging_in', true],
  ['accountsChanged', LIVE, 'logging_in', true],
  ['ethereum accountsChanged', [fake.ADDRESS], 'logging_in'],
  ['statusChanged', 'logged_in', 'logged_in', true],
  ['walletLoadingChanged', false, 'logged_in', false],
];
type Settled = { status: string; value?: unknown; code?: unknown };
const settleAll = (ps: Promise<unknown>[]): Promise<Settled[]> =>
  Promise.allSettled(ps).then(rs => rs.map(r => (r.status === 'fulfilled' ? { status: r.status, value: r.value } : { status: r.status, code: (r.reason as { code?: unknown })?.code })));

/** The stand-in, signed out, with its sign-ins held at each step. */
async function fakeSignedOut() {
  const hana = fake.createHana({ publishableKey: 'pk_test_fake' });
  await hana.ready;
  fake.signInPace.hold = true;
  return hana;
}

describe('SDK 0.7.0 on the real client and on the stand-in', () => {
  afterEach(() => {
    fake.signInPace.hold = false;
    for (let i = 0; i < 4; i++) fake.signInStep();
  });

  it('a repeat login() (and a Connect) joins the running sign-in: one window, the same addresses, the same events', async () => {
    const real = await realClient({ signedIn: false });
    const steps = record07(real.client);
    const first = [real.client.login(), real.client.login()]; // the window is open: joined, brought to the front
    await tick();
    real.say('loginProgress', { stage: 'popup_connected' });
    real.say('loginProgress', { stage: 'chain' }); // the window has done its part: the wallet loads
    await tick();
    const later = [real.client.login(), real.client.ethereum.request({ method: 'eth_requestAccounts' })];
    await tick();
    real.finishLogin();
    const outcomes = await settleAll([...first, ...later]);
    const realSteps = [...steps]; // before destroy() adds its own
    expect(realSteps).toEqual(SIGN_IN);
    expect(real.windows).toHaveLength(1);
    expect(real.asked.filter(m => m === 'hana_login')).toHaveLength(1);
    expect(outcomes).toEqual([...Array(3).fill({ status: 'fulfilled', value: LIVE }), { status: 'fulfilled', value: [fake.ADDRESS] }]);
    real.client.destroy();

    const stand = await fakeSignedOut();
    const standSteps = record07(stand as never);
    const before = fake.signIns.count;
    const standFirst = [stand.login(), stand.login()];
    fake.signInStep(); // the window has done its part
    await tick();
    const standLater = [stand.login(), stand.ethereum.request({ method: 'eth_requestAccounts' })];
    await tick();
    fake.signInStep(); // the wallet is ready
    const standOutcomes = await settleAll([...standFirst, ...standLater]);
    expect(standSteps).toEqual(realSteps);
    expect(standOutcomes).toEqual(outcomes);
    expect(fake.signIns.count - before, 'one sign-in').toBe(1);
  });

  it('cancelLogin() ends the sign-in for every call that joined it', async () => {
    const real = await realClient({ signedIn: false });
    const steps = record07(real.client);
    const calls = [real.client.login(), real.client.login()];
    await tick();
    real.client.cancelLogin();
    const outcomes = await settleAll(calls);
    const realSteps = [...steps];
    expect(outcomes).toEqual([
      { status: 'rejected', code: 'login_cancelled' },
      { status: 'rejected', code: 'login_cancelled' },
    ]);
    real.client.destroy();

    const stand = await fakeSignedOut();
    const standSteps = record07(stand as never);
    const standCalls = [stand.login(), stand.login()];
    stand.cancelLogin();
    expect(await settleAll(standCalls)).toEqual(outcomes);
    expect(standSteps).toEqual(realSteps);
    expect(stand.status).toBe('logged_out');
  });

  it('walletReady(): signed out with no sign-in, 4100; during a sign-in, its addresses', async () => {
    const real = await realClient({ signedIn: false });
    const stand = await fakeSignedOut();
    const [a, b] = [await settleAll([real.client.walletReady()]), await settleAll([stand.walletReady()])];
    expect(b).toEqual(a);
    expect(a).toEqual([{ status: 'rejected', code: 4100 }]);

    const signIn = real.client.login();
    const ready = real.client.walletReady();
    await tick();
    real.finishLogin();
    const realOutcome = await settleAll([signIn, ready]);
    real.client.destroy();

    const standSignIn = stand.login();
    const standReady = stand.walletReady();
    fake.signInStep();
    await tick();
    fake.signInStep();
    expect(await settleAll([standSignIn, standReady])).toEqual(realOutcome);
  });

  it('logout() leaves a sign-out mark until the device is signed out; a page that went first is finished by the next one', async () => {
    // The real client: the vault never answers the sign-out (the page goes away first), so the mark stays.
    const storage = pageStorage();
    const real = await realClient({ storage, holdLogout: true });
    void real.client.logout().catch(() => undefined);
    const marks = () => [...storage.items.keys()].filter(k => k.startsWith(fake.SIGN_OUT_MARK_PREFIX));
    expect(marks(), 'written at once, in the call').toHaveLength(1);
    await tick();
    real.client.destroy();
    expect(marks(), 'left for the next page').toHaveLength(1);
    // The next page: its vault still restores the sign-in, but the client signs out first and never shows it.
    let steps: Step07[] = [];
    const next = await realClient({ storage, watch: c => void (steps = record07(c as never)) });
    await tick();
    const realSteps = [...steps];
    expect(realSteps, 'at `ready` only the status: the restored sign-in is never shown').toEqual([['statusChanged', 'logged_out', 'logged_out', false]]);
    expect(next.asked[0], 'the sign-out goes before anything else').toBe('hana_logout');
    expect(next.client.status).toBe('logged_out');
    expect(next.client.addresses).toBeNull();
    expect(marks(), 'gone once the vault answered').toHaveLength(0);
    next.client.destroy();

    // The stand-in, the same: a slow sign-out the page leaves before it finishes.
    localStorage.setItem('fake-hana.signed-in', 'a');
    const stand = fake.createHana({ publishableKey: 'pk_test_fake' });
    await stand.ready;
    fake.logoutDelay.ms = 60_000;
    void stand.logout().catch(() => undefined);
    const standMarks = () => Object.keys(localStorage).filter(k => k.startsWith(fake.SIGN_OUT_MARK_PREFIX));
    expect(standMarks()).toHaveLength(1);
    stand.destroy();
    fake.logoutDelay.ms = 0;
    expect(fake.isSignedIn(), 'the page went before the device was signed out').toBe(true);
    expect(standMarks()).toHaveLength(1);
    const standNext = fake.createHana({ publishableKey: 'pk_test_fake' });
    const standSteps = record07(standNext as never);
    await standNext.ready;
    await tick();
    expect(standNext.status).toBe('logged_out');
    expect(standNext.addresses).toBeNull();
    expect(fake.isSignedIn(), 'the next page finished the sign-out').toBe(false);
    expect(standMarks()).toHaveLength(0);
    // Recorded from just after creation on both: at `ready` only the status, no restored addresses in between.
    expect(standSteps).toEqual(realSteps);
  });

  it('logout() on a page that lost its link: it fails, and its mark stays for the next page', async () => {
    const storage = pageStorage();
    const real = await realClient({ storage });
    real.load(); // the link is lost
    const realOutcome = await settleAll([real.client.logout()]);
    const realMarks = [...storage.items.keys()].filter(k => k.startsWith(fake.SIGN_OUT_MARK_PREFIX)).length;
    expect(realOutcome).toEqual([{ status: 'rejected', code: 4900 }]);
    expect(realMarks).toBe(1);
    real.client.destroy();

    const stand = await fakeProvider();
    stand.loseLink();
    expect(await settleAll([stand.logout()])).toEqual(realOutcome);
    expect(Object.keys(localStorage).filter(k => k.startsWith(fake.SIGN_OUT_MARK_PREFIX))).toHaveLength(realMarks);
  });

  it("a sign-out that finishes removes its own mark (this page's logout())", async () => {
    const storage = pageStorage();
    const real = await realClient({ storage });
    await real.client.logout();
    expect([...storage.items.keys()]).toEqual([]);
    real.client.destroy();

    const stand = await fakeProvider();
    await stand.logout();
    expect(Object.keys(localStorage).filter(k => k.startsWith(fake.SIGN_OUT_MARK_PREFIX))).toEqual([]);
  });
});
