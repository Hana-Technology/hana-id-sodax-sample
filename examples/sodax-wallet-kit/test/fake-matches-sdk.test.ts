// The stand-in SDK (test/fake-hana.ts) against the real one: the same requests go to the stand-in's `hana.ethereum` and
// to the vendored SDK's own EIP-1193 provider (`HanaEthereumProvider` in @hana-id/web's dist/lib/client/ethereum.js,
// given a small stand-in for its client), and must get the same answers and sign out the same number of times. So the
// kit tests, which run on the stand-in, can't drift from what the SDK in ../../vendor/ really answers.
// (`@hana-id/web` itself is the stand-in in these tests, an alias in vitest.config.ts: the real file is imported by path.)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HanaEthereumProvider } from '../node_modules/@hana-id/web/dist/lib/client/ethereum.js';
import * as fake from './fake-hana.ts';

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
