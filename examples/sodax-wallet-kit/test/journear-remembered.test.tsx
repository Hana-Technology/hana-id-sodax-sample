// A connection the kit remembers (it persists its connections in localStorage, and so does wagmi) to Journear
// Passport, on a later visit where the partner's switch is off. Each "page load" here is a fresh module graph
// (`vi.resetModules()`) over the same localStorage, as a reload is: the real kit (2.3.0 with the Stellar patch), real
// wagmi, the add-on, and test/fake-hana.ts for Journear Passport's SDK.
import '../src/polyfills.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Root } from 'react-dom/client';
import type { IXConnector } from '@sodax/wallet-sdk-react';
import type { JournearPassportSetting } from '../src/journear/index.tsx';

// A reload starts with an empty custom-element registry; here the Stellar Wallets Kit's elements are defined again
// on every simulated load, so a second definition of the same name is ignored.
const define = customElements.define.bind(customElements);
customElements.define = (name, ctor, options) => void (customElements.get(name) ? undefined : define(name, ctor, options));

vi.mock('@hana-id/web', () => import('./fake-hana.ts'));
vi.mock('@hana-id/web/stellar-wallets-kit', () => import('./fake-hana.ts'));

const ON: JournearPassportSetting = { socialLogin: true, publishableKey: 'pk_test_fake' };
const OFF: JournearPassportSetting = { socialLogin: false, publishableKey: 'pk_test_fake' };
const NAME = 'Journear Passport';
const EVM_ADDRESS = '0x1111111111111111111111111111111111111111';
const STELLAR_ADDRESS = 'GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7';

type Probe = {
  evm: IXConnector[];
  stellar: IXConnector[];
  evmAddress?: string;
  stellarAddress?: string;
  stellarConnectorId?: string;
  connectedChains: number;
  ended: number;
  connect?: (c: IXConnector) => Promise<unknown>;
  setSetting?: (s: JournearPassportSetting | undefined) => void;
};
let probe: Probe;
let root: Root | undefined;

const sdkLoads = () => (globalThis as { __fakeHanaLoads?: number }).__fakeHanaLoads ?? 0;

/** A page load: a fresh copy of every module (React and wagmi stay, as the browser's would after a reload). */
async function loadPage(initial: JournearPassportSetting | undefined) {
  vi.resetModules();
  const { StrictMode, useState } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { ChainKeys } = await import('@sodax/types');
  const kit = await import('@sodax/wallet-sdk-react');
  const { JournearPassport } = await import('../src/journear/index.tsx');
  probe = { evm: [], stellar: [], connectedChains: 0, ended: 0 };

  function Probe() {
    probe.evm = kit.useXConnectors({ xChainType: 'EVM' });
    probe.stellar = kit.useXConnectors({ xChainType: 'STELLAR' });
    probe.evmAddress = kit.useXAccount({ xChainType: 'EVM' }).address;
    probe.stellarAddress = kit.useXAccount({ xChainType: 'STELLAR' }).address;
    probe.stellarConnectorId = kit.useXConnection({ xChainType: 'STELLAR' })?.xConnectorId;
    probe.connectedChains = kit.useConnectedChains().chains.length;
    probe.connect = kit.useXConnect().mutateAsync;
    return null;
  }
  function Page() {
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
          onRememberedConnectionEnded={() => probe.ended++}
        />
      </>
    );
  }
  const el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  const tree: ReactNode = (
    <QueryClientProvider client={new QueryClient()}>
      <kit.SodaxWalletProvider
        config={{ EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'http://127.0.0.1:1' } } }, STELLAR: {} }}
      >
        <Page />
      </kit.SodaxWalletProvider>
    </QueryClientProvider>
  );
  root.render(<StrictMode>{tree}</StrictMode>);
}

/** Closing the tab: the page goes, what it stored stays as it was (the add-on's teardown doesn't get to run). */
async function closeTab() {
  const saved = { ...localStorage };
  root?.unmount();
  root = undefined;
  // The unmount's teardown writes to storage; a closed tab's wouldn't, so once it has finished its writes are undone.
  await until('the closed page torn down', () => document.querySelectorAll('iframe').length === 0);
  await settle(300);
  document.body.replaceChildren();
  localStorage.clear();
  for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, v);
}

async function until(what: string, ok: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what} (${JSON.stringify({ ...probe, evm: probe.evm.length, stellar: probe.stellar.length })})`);
    await new Promise(r => setTimeout(r, 10));
  }
}
const settle = (ms = 800) => new Promise(r => setTimeout(r, ms));

/** First visit, switch on: connect Journear Passport on EVM and on Stellar, then close the tab. */
async function connectBothThenClose() {
  await loadPage(ON);
  await until('listed in both lists', () => probe.evm.some(c => c.name === NAME) && probe.stellar.some(c => c.name === NAME));
  await probe.connect?.(probe.evm.find(c => c.name === NAME) as IXConnector);
  await probe.connect?.(probe.stellar.find(c => c.name === NAME) as IXConnector);
  await until('connected on both chains', () => probe.evmAddress === EVM_ADDRESS && probe.stellarAddress === STELLAR_ADDRESS);
  await settle(300);
  await closeTab();
}

const storedStellar = () => {
  const s = JSON.parse(localStorage.getItem('xwagmi-store') ?? '{}') as { state?: { xConnections?: Record<string, { xConnectorId?: string }> } };
  return s.state?.xConnections?.STELLAR?.xConnectorId;
};
const wagmiConnections = () => {
  const s = JSON.parse(localStorage.getItem('wagmi.store') ?? '{}') as { state?: { connections?: { value?: unknown[] } } };
  return s.state?.connections?.value?.length ?? 0;
};
const storedEvm = () => {
  const s = JSON.parse(localStorage.getItem('xwagmi-store') ?? '{}') as { state?: { xConnections?: Record<string, unknown> } };
  return s.state?.xConnections?.EVM;
};

beforeEach(() => localStorage.clear());
afterEach(async () => {
  root?.unmount();
  root = undefined;
  await settle(300);
  document.body.replaceChildren();
});

describe('a remembered Journear Passport connection on a visit where the switch is off', () => {
  it('is cleared on both chains once the settings say off, without loading anything of the SDK', async () => {
    await connectBothThenClose();
    expect(storedStellar()).toBe('journear-passport');
    const loads = sdkLoads();

    await loadPage(OFF);
    await until('no connection on either chain', () => probe.stellarAddress === undefined && probe.evmAddress === undefined);
    await settle();
    expect(probe.stellarAddress).toBeUndefined();
    expect(probe.stellarConnectorId).toBeUndefined();
    expect(probe.evmAddress).toBeUndefined();
    expect(probe.connectedChains).toBe(0); // the widget's pill shows "Connect wallet"
    expect(storedStellar()).toBeUndefined();
    expect(storedEvm()).toBeUndefined();
    expect(wagmiConnections(), "wagmi's stored connections").toBe(0);
    expect(probe.ended, 'reported once').toBe(1);
    expect(probe.evm.some(c => c.name === NAME)).toBe(false);
    expect(probe.stellar.some(c => c.name === NAME)).toBe(false);
    expect(sdkLoads(), 'the SDK was not imported').toBe(loads);
    expect(document.querySelectorAll('iframe').length).toBe(0);
  }, 30_000);

  it('is left alone while the settings are still loading', async () => {
    await connectBothThenClose();
    await loadPage(undefined);
    await settle(1200);
    expect(probe.ended).toBe(0);
    expect(storedStellar()).toBe('journear-passport');
    expect(probe.stellarConnectorId).toBe('journear-passport');
  }, 30_000);

  it('comes back as before when the settings arrive with the switch on', async () => {
    await connectBothThenClose();
    await loadPage(undefined);
    await settle(300);
    probe.setSetting?.(ON);
    await until('reconnected on Stellar', () => probe.stellarAddress === STELLAR_ADDRESS);
    await settle();
    expect(probe.ended).toBe(0);
    expect(probe.stellar.filter(c => c.name === NAME)).toHaveLength(1);
    expect(probe.evm.filter(c => c.name === NAME)).toHaveLength(1);
  }, 30_000);

  it('a stored connection to another Stellar wallet is not touched', async () => {
    localStorage.setItem(
      'xwagmi-store',
      JSON.stringify({
        state: { xConnections: { STELLAR: { xAccount: { address: STELLAR_ADDRESS, xChainType: 'STELLAR' }, xConnectorId: 'freighter' } }, userDisconnected: {} },
        version: 0,
      }),
    );
    await loadPage(OFF);
    await settle(1200);
    expect(storedStellar()).toBe('freighter');
    expect(probe.ended).toBe(0);
  }, 30_000);
});
