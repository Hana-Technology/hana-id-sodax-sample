// The add-on inside Sodax's real wallet kit (`@sodax/wallet-sdk-react` 2.3.0 with the Stellar patch, real wagmi and
// mipd), with Journear Passport's SDK replaced by test/fake-hana.ts. What it checks: the wallet is listed exactly once
// in the EVM and Stellar lists however often the partner's switch flips (also in React StrictMode, which mounts every
// effect twice), the connection ends on "off", and nothing is left behind (hidden frames, live clients).
import '../src/polyfills.ts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChainKeys } from '@sodax/types';
import {
  SodaxWalletProvider,
  useXAccount,
  useXConnect,
  useXConnectors,
  type IXConnector,
  type SodaxWalletConfig,
} from '@sodax/wallet-sdk-react';
import { StrictMode, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useConfig } from 'wagmi';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournearPassport, type JournearPassportSetting } from '../src/journear/index.tsx';
import * as fake from './fake-hana.ts';

vi.mock('@hana-id/web', () => import('./fake-hana.ts'));
vi.mock('@hana-id/web/stellar-wallets-kit', () => import('./fake-hana.ts'));

const ON: JournearPassportSetting = { socialLogin: true, publishableKey: 'pk_test_fake' };
const OFF: JournearPassportSetting = { socialLogin: false, publishableKey: 'pk_test_fake' };

type Probe = {
  evm: IXConnector[];
  stellar: IXConnector[];
  evmAddress: string | undefined;
  connect?: (c: IXConnector) => Promise<unknown>;
  wagmi?: ReturnType<typeof useConfig>;
  setSetting?: (s: JournearPassportSetting) => void;
  errors: unknown[];
  ended: number;
};
const probe: Probe = { evm: [], stellar: [], evmAddress: undefined, errors: [], ended: 0 };

function Probe() {
  probe.evm = useXConnectors({ xChainType: 'EVM' });
  probe.stellar = useXConnectors({ xChainType: 'STELLAR' });
  probe.evmAddress = useXAccount({ xChainType: 'EVM' }).address;
  probe.connect = useXConnect().mutateAsync;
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

async function listedOnce() {
  await until('listed in both lists', () => ours(probe.evm) >= 1 && ours(probe.stellar) >= 1);
  await settle();
  expect(ours(probe.evm), 'EVM list').toBe(1);
  expect(ours(probe.stellar), 'Stellar list').toBe(1);
  expect(wagmiOurs(), "wagmi's connectors").toBe(1);
  expect(mipdOurs(), "wagmi's EIP-6963 store").toBe(1);
  expect(fake.live().length, 'live clients').toBe(1);
  expect(frames(), 'hidden frames').toBe(1);
}

async function gone() {
  await until('gone from both lists', () => ours(probe.evm) === 0 && ours(probe.stellar) === 0 && fake.live().length === 0);
  await settle();
  expect(ours(probe.evm), 'EVM list').toBe(0);
  expect(ours(probe.stellar), 'Stellar list').toBe(0);
  expect(wagmiOurs(), "wagmi's connectors").toBe(0);
  expect(mipdOurs(), "wagmi's EIP-6963 store").toBe(0);
  expect(fake.live().length, 'live clients').toBe(0);
  expect(frames(), 'hidden frames').toBe(0);
}

beforeEach(() => {
  localStorage.clear();
  fake.clients.length = 0;
  fake.failNextStart.value = false;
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
      await gone();
      probe.setSetting?.(ON);
      await listedOnce();
    }
  }, 30_000);

  it('the same without StrictMode', async () => {
    mount(ON, { strict: false });
    await listedOnce();
    for (let i = 0; i < 3; i++) {
      probe.setSetting?.(OFF);
      await gone();
      probe.setSetting?.(ON);
      await listedOnce();
    }
  }, 30_000);

  it('a connection ends when the switch turns off, and the wallet connects again after it is back on', async () => {
    mount(ON);
    await listedOnce();
    for (let i = 0; i < 2; i++) {
      const evm = probe.evm.find(c => c.name === fake.NAME);
      await probe.connect?.(evm as IXConnector);
      await until('connected', () => probe.evmAddress === fake.ADDRESS);
      probe.setSetting?.(OFF);
      await until('disconnected', () => probe.evmAddress === undefined);
      await gone();
      expect(probe.ended, 'turning off in the page is not a remembered connection').toBe(0);
      probe.setSetting?.(ON);
      await listedOnce();
    }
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

  it('a wallet that announces itself while the switch is off does not bring the old entry back', async () => {
    mount(ON);
    await listedOnce();
    probe.setSetting?.(OFF);
    await gone();
    const info = { uuid: crypto.randomUUID(), name: 'Other Wallet', icon: 'data:image/svg+xml,<svg/>', rdns: 'test.other' };
    const provider = { request: async () => [], on() {}, removeListener() {} };
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
    await until('the other wallet is listed', () => probe.evm.some(c => c.name === 'Other Wallet'));
    await settle();
    expect(ours(probe.evm)).toBe(0);
    expect(wagmiOurs()).toBe(0);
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
    await gone();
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
