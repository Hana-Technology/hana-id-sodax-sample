// Two tabs of one partner's site, signed in to Journear Passport, then Disconnect in one of them. Each tab is its own
// copy of every module (`vi.resetModules()`): the real kit (2.3.0 with the Stellar patch), its persisted store, wagmi's
// config, the add-on and test/fake-hana.ts for Journear Passport's SDK, over one localStorage, as real tabs of one site
// share theirs. The kit keeps its connections in that storage and every tab writes its own copy of them there on every
// change, so a tab that still shows a connection puts it back for the next page load of any tab.
//
// What the user should see (the README's "Signing out"): signing out in one tab ends the other tab too, on every chain;
// a reload after it stays signed out and opens no sign-in window (only a click may start a sign-in).
import '../src/polyfills.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import type { IXConnector, useXDisconnect } from '@sodax/wallet-sdk-react';
import type { JournearPassportSetting } from '../src/journear/index.tsx';

// Each tab defines the Stellar Wallets Kit's custom elements again; a second definition of a name is ignored.
const define = customElements.define.bind(customElements);
customElements.define = (name, ctor, options) => void (customElements.get(name) ? undefined : define(name, ctor, options));

const ON: JournearPassportSetting = { socialLogin: true, publishableKey: 'pk_test_fake' };
const NAME = 'Journear Passport';
const EVM_ADDRESS = '0x1111111111111111111111111111111111111111';
const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';

type Fake = typeof import('./fake-hana.ts');
type Probe = {
  evm: IXConnector[];
  stellar: IXConnector[];
  evmAddress?: string;
  stellarAddress?: string;
  /** What the widget's pill counts: "Connected" when above 0, "Connect wallet" at 0. */
  connectedChains: number;
  /** Renders where the kit's Stellar list lacked Journear Passport (a test resets it). */
  stellarWithout: number;
  connect?: (c: IXConnector) => Promise<unknown>;
  disconnect?: ReturnType<typeof useXDisconnect>;
};
type Tab = {
  name: string;
  probe: Probe;
  root: Root;
  fake: () => Promise<Fake>;
  /** A change in the tab's kit (here a refresh of its Stellar list): the kit writes its whole copy to storage again. */
  touch: () => Promise<void>;
};
const open: Tab[] = [];

/** Opens a tab (or reloads one: the same name again) on the partner's page with the switch on. */
async function openTab(name: string): Promise<Tab> {
  (globalThis as { __fakeHanaTab?: string }).__fakeHanaTab = name;
  vi.resetModules();
  const { StrictMode } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { ChainKeys } = await import('@sodax/types');
  const kit = await import('@sodax/wallet-sdk-react');
  const stellarKit = await import('@sodax/wallet-sdk-react/xchains/stellar');
  const { JournearPassport } = await import('../src/journear/index.tsx');
  const probe: Probe = { evm: [], stellar: [], connectedChains: 0, stellarWithout: 0 };

  function Probe() {
    probe.evm = kit.useXConnectors({ xChainType: 'EVM' });
    probe.stellar = kit.useXConnectors({ xChainType: 'STELLAR' });
    if (!probe.stellar.some(c => c.name === NAME)) probe.stellarWithout++;
    probe.evmAddress = kit.useXAccount({ xChainType: 'EVM' }).address;
    probe.stellarAddress = kit.useXAccount({ xChainType: 'STELLAR' }).address;
    probe.connectedChains = kit.useConnectedChains().chains.length;
    probe.connect = kit.useXConnect().mutateAsync;
    probe.disconnect = kit.useXDisconnect();
    return null;
  }
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  const tree: ReactNode = (
    <QueryClientProvider client={new QueryClient()}>
      <kit.SodaxWalletProvider
        config={{ EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'http://127.0.0.1:1' } } }, STELLAR: {} }}
      >
        <Probe />
        <JournearPassport
          setting={ON}
          environment="sandbox-dev"
          evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
          stellarNetworkPassphrase="Test SDF Network ; September 2015"
          onError={e => console.log('ADDON ERROR', e)}
        />
      </kit.SodaxWalletProvider>
    </QueryClientProvider>
  );
  root.render(<StrictMode>{tree}</StrictMode>);
  await until(`${name}: listed in both lists`, () => probe.evm.some(c => c.name === NAME) && probe.stellar.some(c => c.name === NAME));
  // This tab's copy of the stand-in SDK: the one the add-on has imported by now (before another tab resets modules).
  const fakeModule = await import('./fake-hana.ts');
  const tab = { name, probe, root, fake: async () => fakeModule, touch: () => stellarKit.addStellarWalletModules([]) };
  open.push(tab);
  return tab;
}

/**
 * Reloads a tab: the page goes without its teardown writing anything (a reload runs no React cleanup), and the page
 * loads again. The other tabs are left settled first, so nothing of theirs is undone with the teardown's writes.
 */
async function reload(tab: Tab): Promise<Tab> {
  const saved = { ...localStorage };
  const fake = await tab.fake();
  tab.root.unmount();
  open.splice(open.indexOf(tab), 1);
  await until(`${tab.name}: torn down`, () => fake.live().length === 0);
  await settle(300);
  localStorage.clear();
  for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, v);
  return openTab(tab.name);
}

async function until(what: string, ok: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`);
    await new Promise(r => setTimeout(r, 10));
  }
}
const settle = (ms = 800) => new Promise(r => setTimeout(r, ms)); // past the kit's Stellar discovery (0, 100, 500 ms)
const signedIn = () => localStorage.getItem('fake-hana.signed-in') !== null;
const storedStellar = () => {
  const s = JSON.parse(localStorage.getItem('xwagmi-store') ?? '{}') as { state?: { xConnections?: Record<string, { xConnectorId?: string }> } };
  return s.state?.xConnections?.STELLAR?.xConnectorId;
};

/** Tab 1 connects Journear Passport on EVM and Stellar (one sign-in); tab 2 opens, signed in too. */
async function twoTabsSignedIn(): Promise<[Tab, Tab]> {
  const one = await openTab('tab 1');
  await one.probe.connect?.(one.probe.evm.find(c => c.name === NAME) as IXConnector);
  await one.probe.connect?.(one.probe.stellar.find(c => c.name === NAME) as IXConnector);
  await until('tab 1 connected on both chains', () => one.probe.evmAddress === EVM_ADDRESS && one.probe.stellarAddress === STELLAR_ADDRESS);
  await settle(300);
  const two = await openTab('tab 2');
  await until('tab 2 connected on both chains', () => two.probe.evmAddress === EVM_ADDRESS && two.probe.stellarAddress === STELLAR_ADDRESS);
  await settle(300);
  expect((await one.fake()).signIns.count + (await two.fake()).signIns.count, 'one sign-in').toBe(1);
  return [one, two];
}

/** The widget's Disconnect: every connected chain at once. */
async function disconnectAll(tab: Tab) {
  await Promise.all([tab.probe.disconnect?.({ xChainType: 'EVM' }), tab.probe.disconnect?.({ xChainType: 'STELLAR' })]);
  await until(`${tab.name}: nothing connected`, () => tab.probe.connectedChains === 0);
}

beforeEach(() => localStorage.clear());
afterEach(async () => {
  for (const tab of open.splice(0)) tab.root.unmount();
  await settle(300);
  document.body.replaceChildren();
  (globalThis as { __fakeHanaClients?: Set<unknown> }).__fakeHanaClients?.clear();
});

describe('two tabs, then Disconnect in one', () => {
  it('signs the other tab out too, on every chain', async () => {
    const [one, two] = await twoTabsSignedIn();
    one.probe.stellarWithout = 0;

    await disconnectAll(two);

    expect(signedIn(), 'signed out on this device').toBe(false);
    await until('tab 1 shows nothing connected', () => one.probe.connectedChains === 0, 2000);
    expect(one.probe.evmAddress).toBeUndefined();
    expect(one.probe.stellarAddress).toBeUndefined();
    await settle();
    expect(one.probe.connectedChains, 'and it stays so').toBe(0);
    expect(one.probe.stellarWithout, "tab 1's Stellar list kept Journear Passport throughout, for the next Connect").toBe(0);
    expect((await one.fake()).signIns.count, 'no sign-in started in tab 1').toBe(1);
  }, 40_000);

  it('a reload of that tab stays signed out: nothing connected, no sign-in started without a click', async () => {
    const [one, two] = await twoTabsSignedIn();
    await disconnectAll(two);
    await settle(); // tab 1 hears of it
    await one.touch(); // and its kit writes what it shows, as it does on its next change of any kind

    const again = await reload(two);
    await settle(1200);

    expect((await again.fake()).signIns.count, 'no sign-in started by the page load').toBe(0);
    expect(signedIn(), 'still signed out').toBe(false);
    expect(again.probe.connectedChains, 'the pill says "Connect wallet"').toBe(0);
    expect(storedStellar(), 'no Stellar connection stored').toBeUndefined();
    expect(one.probe.connectedChains, 'tab 1 too').toBe(0);
  }, 40_000);
});

// The second fault on its own: whatever left it there (a tab that hadn't caught up yet, an older version of the page),
// a stored Stellar connection to Journear Passport while the user is signed out must not start a sign-in on load.
describe('a page load with a stored Stellar connection to Journear Passport, while signed out', () => {
  it('forgets it, and starts no sign-in', async () => {
    localStorage.setItem(
      'xwagmi-store',
      JSON.stringify({
        state: { xConnections: { STELLAR: { xAccount: { address: STELLAR_ADDRESS, xChainType: 'STELLAR' }, xConnectorId: 'journear-passport' } }, userDisconnected: {} },
        version: 0,
      }),
    );
    const tab = await openTab('tab');
    await settle(1200);

    expect((await tab.fake()).signIns.count, 'no sign-in started by the page load').toBe(0);
    expect(signedIn()).toBe(false);
    expect(tab.probe.stellarAddress).toBeUndefined();
    expect(tab.probe.connectedChains).toBe(0);
    expect(storedStellar()).toBeUndefined();
    // Connect is still the user's click, and a sign-in.
    await tab.probe.connect?.(tab.probe.stellar.find(c => c.name === NAME) as IXConnector);
    await until('connected on request', () => tab.probe.stellarAddress === STELLAR_ADDRESS);
    expect((await tab.fake()).signIns.count).toBe(1);
  }, 30_000);

  it('signed in: reconnects by itself as before, with no sign-in', async () => {
    localStorage.setItem('fake-hana.signed-in', 'a');
    localStorage.setItem(
      'xwagmi-store',
      JSON.stringify({
        state: { xConnections: { STELLAR: { xAccount: { address: STELLAR_ADDRESS, xChainType: 'STELLAR' }, xConnectorId: 'journear-passport' } }, userDisconnected: {} },
        version: 0,
      }),
    );
    const tab = await openTab('tab');
    await until('reconnected on Stellar', () => tab.probe.stellarAddress === STELLAR_ADDRESS);
    await settle();
    expect((await tab.fake()).signIns.count).toBe(0);
    expect(storedStellar()).toBe('journear-passport');
  }, 30_000);
});
