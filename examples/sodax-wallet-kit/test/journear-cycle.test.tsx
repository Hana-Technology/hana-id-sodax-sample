// The add-on inside Sodax's real wallet kit (`@sodax/wallet-sdk-react` 2.4.0 with the Stellar patch, real wagmi and
// mipd), with Journear Passport's SDK replaced by test/fake-hana.ts (which follows the SDK's one EIP-6963 entry per
// page). What it checks: however often the partner's switch flips (also in React StrictMode, which mounts every effect
// twice), wagmi keeps exactly one Journear Passport connector and its EIP-6963 store one entry, the Stellar list has
// it exactly once while on and not while off, the widget's filter hides the EVM connector while off (and connecting
// through it fails), the connection ends on "off" and comes back by itself on "on" (the user is still signed in), an
// explicit Disconnect is respected across off/on, and nothing is left behind (hidden frames, live clients). And what
// Disconnect does, chain by chain: it signs the user out (Stellar through the patched kit, EVM through wagmi and SDK
// 0.5.1), and the next Connect is a new sign-in, where the user can pick another account.
// The test reads wagmi's EIP-6963 store (`config._internal.mipd`) to count entries; the add-on itself doesn't.
import '../src/polyfills.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChainKeys } from '@sodax/types';
import {
  SodaxWalletProvider,
  useXAccount,
  useXConnect,
  useXConnectors,
  useXDisconnect,
  useXSignMessage,
  type IXConnector,
  type SodaxWalletConfig,
} from '@sodax/wallet-sdk-react';
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useConfig } from 'wagmi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournearPassport, isJournearPassportConnector, type JournearPassportSetting } from '../src/journear/index.tsx';
import * as fake from './fake-hana.ts';

// Journear Passport's SDK is test/fake-hana.ts here (an alias in vitest.config.ts).

const ON: JournearPassportSetting = { socialLogin: true, publishableKey: 'pk_test_fake' };
const OFF: JournearPassportSetting = { socialLogin: false, publishableKey: 'pk_test_fake' };

type Probe = {
  evm: IXConnector[];
  stellar: IXConnector[];
  evmAddress: string | undefined;
  stellarAddress: string | undefined;
  connect?: (c: IXConnector) => Promise<unknown>;
  disconnect?: ReturnType<typeof useXDisconnect>;
  sign?: ReturnType<typeof useXSignMessage>['mutateAsync'];
  wagmi?: ReturnType<typeof useConfig>;
  setSetting?: (s: JournearPassportSetting) => void;
  errors: unknown[];
  ended: number;
};
const probe: Probe = { evm: [], stellar: [], evmAddress: undefined, stellarAddress: undefined, errors: [], ended: 0 };

function Probe() {
  probe.evm = useXConnectors({ xChainType: 'EVM' });
  probe.stellar = useXConnectors({ xChainType: 'STELLAR' });
  probe.evmAddress = useXAccount({ xChainType: 'EVM' }).address;
  probe.stellarAddress = useXAccount({ xChainType: 'STELLAR' }).address;
  probe.connect = useXConnect().mutateAsync;
  probe.disconnect = useXDisconnect();
  probe.sign = useXSignMessage().mutateAsync;
  probe.wagmi = useConfig();
  return null;
}

function Page({ initial }: { initial: JournearPassportSetting }) {
  const [setting, setSetting] = useState(initial);
  probe.setSetting = setSetting;
  return (
    <>
      <Probe />
      <JournearPassport
        setting={setting}
        environment="sandbox-dev"
        evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
        stellarNetworkPassphrase="Test SDF Network ; September 2015"
        onError={e => probe.errors.push(e)}
        onRememberedConnectionEnded={() => probe.ended++}
      />
    </>
  );
}

const walletConfig: SodaxWalletConfig = {
  EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'http://127.0.0.1:1' } } },
  STELLAR: {},
};

let root: Root | undefined;
function mount(initial: JournearPassportSetting, { strict = true } = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  const tree: ReactNode = (
    <QueryClientProvider client={new QueryClient()}>
      <SodaxWalletProvider config={walletConfig}>
        <Page initial={initial} />
      </SodaxWalletProvider>
    </QueryClientProvider>
  );
  root.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

const ours = (list: readonly { name: string }[]) => list.filter(c => c.name === fake.NAME).length;
/** What the widget shows while the switch is off: the kit's EVM list without Journear Passport's connector. */
const shownWhileOff = (list: readonly IXConnector[]) => ours(list.filter(c => !isJournearPassportConnector(c)));
const wagmiOurs = () => ours(probe.wagmi?.connectors ?? []);
const mipdOurs = () =>
  (probe.wagmi as unknown as undefined | { _internal: { mipd?: { getProviders(): { info: { rdns: string } }[] } } })?._internal.mipd
    ?.getProviders()
    .filter(p => p.info.rdns === fake.RDNS).length ?? 0;
const frames = () => document.querySelectorAll('iframe[name^="hana-vault-"]').length;

async function until(what: string, ok: () => boolean, ms = 4000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what} (EVM ${ours(probe.evm)}, Stellar ${ours(probe.stellar)}, live ${fake.live().length}, frames ${frames()})`);
    await new Promise(r => setTimeout(r, 10));
  }
}
const settle = (ms = 700) => new Promise(r => setTimeout(r, ms)); // past the kit's Stellar discovery (0, 100, 500 ms)
/** Every message along an error's `cause` chain (the patched kit keeps the wallet's own error as `cause`). */
const said = (e: unknown): string => (e ? `${String((e as Error).message)} ${said((e as { cause?: unknown }).cause)}` : '');

async function listedOnce() {
  await until('listed in both lists', () => ours(probe.evm) >= 1 && ours(probe.stellar) >= 1 && fake.live().length === 1);
  await settle();
  expect(ours(probe.evm), 'EVM list').toBe(1);
  expect(ours(probe.stellar), 'Stellar list').toBe(1);
  expect(wagmiOurs(), "wagmi's connectors").toBe(1);
  expect(mipdOurs(), "wagmi's EIP-6963 store").toBe(1);
  expect(fake.live().length, 'live clients').toBe(1);
  expect(frames(), 'hidden frames').toBe(1);
}

/** Off after it was on: out of the Stellar list, wagmi's one connector kept but hidden by the widget's filter. */
async function off() {
  await until('off', () => ours(probe.stellar) === 0 && fake.live().length === 0);
  await settle();
  expect(ours(probe.stellar), 'Stellar list').toBe(0);
  expect(shownWhileOff(probe.evm), 'EVM list as the widget shows it').toBe(0);
  expect(wagmiOurs(), "wagmi's connectors (the one kept connector)").toBe(1);
  expect(mipdOurs(), "wagmi's EIP-6963 store").toBe(1);
  expect(fake.live().length, 'live clients').toBe(0);
  expect(frames(), 'hidden frames').toBe(0);
}

beforeEach(() => {
  localStorage.clear();
  fake.clients.length = 0;
  fake.failNextStart.value = false;
  fake.chooser.pick = 'a';
  fake.signIns.count = 0;
  fake.signIns.via.length = 0;
  fake.logoutDelay.ms = 0;
  fake.logoutFails.value = false;
  fake.isAvailableFails.value = false;
  probe.errors = [];
  probe.ended = 0;
});

afterEach(async () => {
  root?.unmount();
  root = undefined;
  await until('teardown after unmount', () => fake.live().length === 0);
  document.body.replaceChildren();
});

describe('JournearPassport in the kit: the partner switch', () => {
  it('off and on three times: exactly one entry in each list, in StrictMode', async () => {
    mount(ON);
    await listedOnce();
    for (let i = 0; i < 3; i++) {
      probe.setSetting?.(OFF);
      await off();
      probe.setSetting?.(ON);
      await listedOnce();
    }
  }, 30_000);

  it('the same without StrictMode', async () => {
    mount(ON, { strict: false });
    await listedOnce();
    for (let i = 0; i < 3; i++) {
      probe.setSetting?.(OFF);
      await off();
      probe.setSetting?.(ON);
      await listedOnce();
    }
  }, 30_000);

  it('a connection ends when the switch turns off, and comes back by itself when it is on again', async () => {
    mount(ON);
    await listedOnce();
    await probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected', () => probe.evmAddress === fake.ADDRESS);
    for (let i = 0; i < 3; i++) {
      probe.setSetting?.(OFF);
      await until('disconnected', () => probe.evmAddress === undefined);
      await off();
      expect(probe.ended, 'turning off in the page is not a remembered connection').toBe(0);
      probe.setSetting?.(ON);
      await listedOnce();
      // The user is still signed in: the wallet says so when it comes back, and wagmi connects again by itself.
      await until('connected again by itself', () => probe.evmAddress === fake.ADDRESS);
    }
  }, 30_000);

  it('after the user pressed Disconnect, the wallet coming back does not show as connected', async () => {
    mount(ON);
    await listedOnce();
    await probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected', () => probe.evmAddress === fake.ADDRESS);
    await probe.disconnect?.({ xChainType: 'EVM' });
    await until('disconnected', () => probe.evmAddress === undefined);
    probe.setSetting?.(OFF);
    await off();
    probe.setSetting?.(ON);
    await listedOnce();
    await settle();
    expect(probe.evmAddress, "the kit keeps the user's choice").toBeUndefined();
    // Connecting again is the user's click, and it works: a new sign-in, since Disconnect signed the user out.
    await probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected on request', () => probe.evmAddress === fake.ADDRESS);
    expect(fake.signIns.count, 'the first Connect, then the one after Disconnect').toBe(2);
  }, 30_000);

  it('while off, the kept connector cannot be connected (the widget hides it; a kit that shows it gets the SDK error)', async () => {
    mount(ON);
    await listedOnce();
    probe.setSetting?.(OFF);
    await off();
    const kept = probe.evm.find(c => c.name === fake.NAME) as IXConnector;
    expect(isJournearPassportConnector(kept)).toBe(true);
    const error = await probe.connect?.(kept).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(said(error)).toContain(fake.TURNED_OFF);
    expect(probe.evmAddress).toBeUndefined();
  }, 30_000);

  it('fast flips (back on before the teardown has finished) leave one entry and nothing behind', async () => {
    mount(ON);
    await listedOnce();
    for (let i = 0; i < 3; i++) {
      probe.setSetting?.(OFF);
      await new Promise(r => setTimeout(r, 0));
      probe.setSetting?.(ON);
      await new Promise(r => setTimeout(r, 0));
    }
    await listedOnce();
    expect(fake.clients.filter(c => !c.destroyed)).toHaveLength(1);
  }, 30_000);

  it('a wallet that announces itself while the switch is off adds no second entry', async () => {
    mount(ON);
    await listedOnce();
    probe.setSetting?.(OFF);
    await off();
    const info = { uuid: crypto.randomUUID(), name: 'Other Wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'test.other' };
    const provider = { request: async () => [], on() {}, removeListener() {} };
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
    await until('the other wallet is listed', () => probe.evm.some(c => c.name === 'Other Wallet'));
    await settle();
    expect(shownWhileOff(probe.evm)).toBe(0);
    expect(wagmiOurs()).toBe(1);
    expect(mipdOurs()).toBe(1);
    probe.setSetting?.(ON);
    await listedOnce();
  }, 30_000);

  it('with the switch off from the start, nothing of the SDK runs', async () => {
    mount(OFF);
    await settle();
    expect(fake.clients).toHaveLength(0);
    expect(ours(probe.evm)).toBe(0);
    expect(ours(probe.stellar)).toBe(0);
    expect(frames()).toBe(0);
  });

  it('a wallet that cannot start reports it once and leaves the lists', async () => {
    fake.failNextStart.value = true;
    mount(ON);
    await until('the error is reported', () => probe.errors.length > 0);
    await off();
    expect(probe.errors).toHaveLength(1);
    expect((probe.errors[0] as { code?: string }).code).toBe('origin_not_allowed');
  }, 30_000);

  it('unmounting removes the wallet, its frame and its listeners', async () => {
    mount(ON);
    await listedOnce();
    root?.unmount();
    root = undefined;
    await until('torn down', () => fake.live().length === 0 && frames() === 0);
    expect(fake.clients.every(c => c.ethereum.listenerCount() === 0)).toBe(true);
  }, 30_000);
});

// Disconnect on Stellar reaches the wallet's Stellar Wallets Kit module (the patched kit calls its `disconnect()`,
// which is `hana.logout()`), so the user is signed out rather than only forgotten by the kit.
describe('JournearPassport in the kit: Disconnect on Stellar', () => {
  const connectStellar = async () => {
    await probe.connect?.(probe.stellar.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected on Stellar', () => probe.stellarAddress === fake.STELLAR_ADDRESS);
  };
  const connectEvm = async () => {
    await probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected on EVM', () => probe.evmAddress === fake.ADDRESS);
  };

  it('signs the user out of Journear Passport, once', async () => {
    mount(ON);
    await listedOnce();
    await connectStellar();
    expect(fake.isSignedIn()).toBe(true);

    await probe.disconnect?.({ xChainType: 'STELLAR' });

    expect(probe.stellarAddress).toBeUndefined();
    expect(fake.live()[0]?.logouts, 'the module was told').toBe(1);
    expect(fake.isSignedIn(), 'signed out on this device').toBe(false);
  }, 30_000);

  it('connected on both chains, also ends the EVM connection (one sign-in for every chain)', async () => {
    mount(ON);
    await listedOnce();
    await connectEvm();
    await connectStellar();

    await probe.disconnect?.({ xChainType: 'STELLAR' });

    await until('EVM ended too', () => probe.evmAddress === undefined);
    expect(probe.stellarAddress).toBeUndefined();
    expect(fake.isSignedIn()).toBe(false);
    await settle();
    expect(probe.evmAddress, 'and it stays ended').toBeUndefined();
  }, 30_000);

  it("when the wallet's sign-out fails, the kit still ends the Stellar connection, with one warning", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mount(ON);
      await listedOnce();
      await connectStellar();
      fake.logoutFails.value = true;

      await probe.disconnect?.({ xChainType: 'STELLAR' });

      expect(probe.stellarAddress, 'the kit forgot the connection').toBeUndefined();
      expect(fake.live()[0]?.logouts, 'the module was told').toBe(1);
      expect(fake.isSignedIn(), 'the wallet could not sign out').toBe(true);
      expect(warn.mock.calls.filter(c => String(c[0]).includes('Stellar wallet disconnect failed'))).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("a sign-out slower than the kit's one second: the kit ends the connection at one second, the sign-out still finishes", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mount(ON);
      await listedOnce();
      await connectStellar();
      fake.logoutDelay.ms = 1_800;

      const started = Date.now();
      await probe.disconnect?.({ xChainType: 'STELLAR' });
      const took = Date.now() - started;

      expect(took, 'the kit waited about one second, not for the whole sign-out').toBeGreaterThanOrEqual(900);
      expect(took).toBeLessThan(1_700);
      expect(probe.stellarAddress).toBeUndefined();
      expect(fake.isSignedIn(), 'still signing out').toBe(true);
      expect(warn.mock.calls.filter(c => String(c[0]).includes('Stellar wallet disconnect failed'))).toHaveLength(1);
      await until('the sign-out finished', () => !fake.isSignedIn(), 3_000);
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("the widget's Disconnect (every chain at once) leaves nothing connected and the user signed out", async () => {
    mount(ON);
    await listedOnce();
    await connectEvm();
    await connectStellar();

    await Promise.all([probe.disconnect?.({ xChainType: 'EVM' }), probe.disconnect?.({ xChainType: 'STELLAR' })]);

    await until('both ended', () => probe.evmAddress === undefined && probe.stellarAddress === undefined);
    expect(fake.isSignedIn()).toBe(false);
    expect(ours(probe.stellar), 'still listed, ready for the next Connect').toBe(1);
  }, 30_000);
});

// Disconnect on EVM: wagmi's disconnect asks the wallet to give up its access (`wallet_revokePermissions`), and
// Journear Passport's SDK 0.5.1 answers by signing the user out (`hana.logout()`), so the next Connect is a new sign-in.
// The Stellar Wallets Kit has no way to tell the kit's Stellar part; the add-on does, from the wallet's own sign-out.
describe('JournearPassport in the kit: Disconnect on EVM (SDK 0.5.1)', () => {
  const connectEvm = async (address = fake.ADDRESS) => {
    await probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected on EVM', () => probe.evmAddress === address);
  };
  const connectStellar = async (address = fake.STELLAR_ADDRESS) => {
    await probe.connect?.(probe.stellar.find(c => c.name === fake.NAME) as IXConnector);
    await until('connected on Stellar', () => probe.stellarAddress === address);
  };

  it('signs the user out, and the next Connect goes through sign-in', async () => {
    mount(ON);
    await listedOnce();
    await connectEvm();
    expect(fake.signIns.count).toBe(1);

    await probe.disconnect?.({ xChainType: 'EVM' });

    await until('disconnected', () => probe.evmAddress === undefined);
    expect(fake.live()[0]?.logouts, 'the wallet was told').toBe(1);
    expect(fake.isSignedIn(), 'signed out on this device').toBe(false);
    expect(fake.live()[0]?.ethereum.calls).toContain('wallet_revokePermissions');

    await connectEvm();
    expect(fake.signIns.count, 'a new sign-in, not the old session').toBe(2);
    expect(fake.isSignedIn()).toBe(true);
  }, 30_000);

  it('connected on both chains, ends the session, and the kit shows Stellar as ended too (the add-on tells it)', async () => {
    mount(ON);
    await listedOnce();
    await connectEvm();
    await connectStellar();
    expect(fake.signIns.count, 'one sign-in for both chains').toBe(1);

    await probe.disconnect?.({ xChainType: 'EVM' });

    await until('EVM ended', () => probe.evmAddress === undefined);
    expect(fake.isSignedIn(), 'the session has ended, for every chain').toBe(false);
    // The Stellar Wallets Kit can't tell the kit; the add-on hears the wallet's sign-out and ends it there.
    await until('Stellar ended', () => probe.stellarAddress === undefined);
    await settle();
    expect(probe.stellarAddress, 'and it stays ended').toBeUndefined();
    expect(ours(probe.stellar), 'still listed, ready for the next Connect').toBe(1);
    expect(fake.signIns.count, 'no sign-in started').toBe(1);
    expect(fake.live()[0]?.logouts, 'one sign-out: ending the Stellar connection does not sign out again').toBe(1);

    // The next Connect on Stellar is the user's click, and a new sign-in.
    await connectStellar();
    expect(fake.signIns.count).toBe(2);
  }, 30_000);

  it('the next Connect can pick up a different account', async () => {
    mount(ON);
    await listedOnce();
    await connectEvm(fake.ACCOUNT_A.evm);
    await probe.disconnect?.({ xChainType: 'EVM' });
    await until('disconnected', () => probe.evmAddress === undefined);

    fake.chooser.pick = 'b'; // in the sign-in window, the user signs in with another account
    await connectEvm(fake.ACCOUNT_B.evm);
    await connectStellar(fake.ACCOUNT_B.stellar);
    expect(fake.signIns.count).toBe(2);
  }, 30_000);

  it('a Connect while the sign-out is still running waits for it, then asks for a new sign-in through the in-page button', async () => {
    fake.logoutDelay.ms = 400; // longer than wagmi waits (100 ms) before it calls the Disconnect done
    mount(ON);
    await listedOnce();
    await connectEvm();

    await probe.disconnect?.({ xChainType: 'EVM' });
    await until('disconnected', () => probe.evmAddress === undefined);
    expect(fake.isSignedIn(), 'the sign-out is still running').toBe(true);

    await connectEvm();
    expect(fake.signIns.count, 'a new sign-in, not the session being signed out').toBe(2);
    // After the wait the browser no longer lets the window open from the click: Journear Passport's in-page button.
    expect(fake.signIns.via).toEqual(['window', 'button']);
    expect(fake.live()[0]?.logouts).toBe(1);
  }, 30_000);
});

// The stand-in answers `wallet_revokePermissions` as SDK 0.5.1's `hana.ethereum` does (hana-id
// packages/web/src/client/ethereum.ts), so the tests above use the same answers wagmi gets from the real SDK.
// SDK 0.7.0: a repeat sign-in joins the running one (the stand-in's join is checked against the real client in
// test/fake-matches-sdk.test.ts). With Sodax's kit the common case is a second Connect while the first sign-in runs.
describe('JournearPassport in the kit: a second Connect while a sign-in runs (SDK 0.7.0)', () => {
  const outcome = (p: Promise<unknown> | undefined) => (p ?? Promise.resolve()).then(() => 'connected', (e: unknown) => said(e).trim());
  /** Lets the held sign-in through its two steps (the window, then the wallet loading). */
  const finishSignIn = async () => {
    fake.signInStep();
    await until('the wallet is loading', () => fake.live()[0]?.walletLoading === true);
    fake.signInStep();
  };
  beforeEach(() => {
    fake.signInPace.hold = true;
  });
  afterEach(() => {
    fake.signInPace.hold = false;
    for (let i = 0; i < 4; i++) fake.signInStep();
    vi.restoreAllMocks();
  });

  it.each(['EVM', 'STELLAR'] as const)('%s: the second Connect joins the first sign-in; one sign-in, connected', async chain => {
    const getAddress = vi.spyOn(fake.HanaIdModule.prototype, 'getAddress');
    mount(ON);
    await listedOnce();
    const connector = () => (chain === 'EVM' ? probe.evm : probe.stellar).find(c => c.name === fake.NAME) as IXConnector;
    const first = outcome(probe.connect?.(connector()));
    await until('signing in', () => fake.live()[0]?.status === 'logging_in');
    const second = outcome(probe.connect?.(connector()));
    await finishSignIn();
    const address = chain === 'EVM' ? fake.ADDRESS : fake.STELLAR_ADDRESS;
    await until('connected', () => (chain === 'EVM' ? probe.evmAddress : probe.stellarAddress) === address);
    expect(await first).toBe('connected');
    expect(await second).toBe('connected');
    expect(fake.signIns.count, 'one sign-in').toBe(1);
    // Both Connects reached the wallet (the second while the first sign-in ran): the stand-in joined them.
    const asked = chain === 'EVM' ? fake.live()[0]?.ethereum.calls.filter(m => m === 'eth_requestAccounts').length : getAddress.mock.calls.length;
    expect(asked, 'both Connects asked the wallet').toBe(2);
  }, 30_000);

  it('Connect on Stellar while the EVM sign-in runs: one sign-in for both chains', async () => {
    mount(ON);
    await listedOnce();
    const evm = outcome(probe.connect?.(probe.evm.find(c => c.name === fake.NAME) as IXConnector));
    await until('signing in', () => fake.live()[0]?.status === 'logging_in');
    const stellar = outcome(probe.connect?.(probe.stellar.find(c => c.name === fake.NAME) as IXConnector));
    await finishSignIn();
    await until('connected on both', () => probe.evmAddress === fake.ADDRESS && probe.stellarAddress === fake.STELLAR_ADDRESS);
    expect([await evm, await stellar]).toEqual(['connected', 'connected']);
    expect(fake.signIns.count, 'one sign-in').toBe(1);
  }, 30_000);
});

describe('the stand-in SDK: wallet_revokePermissions as in 0.5.1', () => {
  const client = () => {
    const hana = fake.createHana({ publishableKey: 'pk_test_fake' });
    localStorage.setItem('fake-hana.signed-in', 'a');
    return hana;
  };
  afterEach(() => {
    for (const c of fake.live()) c.destroy();
  });

  it('[{ eth_accounts: {} }]: signs out (hana.logout()) and answers null; twice at once is one sign-out', async () => {
    const hana = client();
    const revoke = () => hana.ethereum.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] });
    await expect(Promise.all([revoke(), revoke()])).resolves.toEqual([null, null]);
    expect(hana.logouts).toBe(1);
    expect(fake.isSignedIn()).toBe(false);
  });

  it('other permission names only: revokes nothing, null', async () => {
    const hana = client();
    await expect(hana.ethereum.request({ method: 'wallet_revokePermissions', params: [{ other: {} }] })).resolves.toBeNull();
    expect(hana.logouts).toBe(0);
    expect(fake.isSignedIn()).toBe(true);
  });

  it.each([[undefined], [[]], [[{}]], [[{ eth_accounts: true }]], [[{ '': {} }]], [[{ eth_accounts: {} }, {}]], [{ eth_accounts: {} }]])(
    'malformed params %j: -32602, nothing signed out',
    async params => {
      const hana = client();
      await expect(hana.ethereum.request({ method: 'wallet_revokePermissions', params })).rejects.toMatchObject({ code: -32602 });
      expect(hana.logouts).toBe(0);
      expect(fake.isSignedIn()).toBe(true);
    },
  );

  it('wallet_requestPermissions stays 4200, as in the real SDK', async () => {
    const hana = client();
    await expect(hana.ethereum.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })).rejects.toMatchObject({ code: 4200 });
  });
});
