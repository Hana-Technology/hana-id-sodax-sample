// Partner B as a new visitor gets it from the stand-ins (server/stand-in.ts, which the hosted copy and the local servers
// share): the switch is off, and the add-on, in the real kit, loads none of Journear Passport's SDK. A visitor who
// flipped Partner B on gets the SDK; another visitor still doesn't. Each case is a fresh page load
// (`vi.resetModules()`), so the count of SDK loads (test/fake-hana.ts) shows whether the SDK was imported.
import '../src/polyfills.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Root } from 'react-dom/client';
import { SWITCH_COOKIE, answerStandIn, partnerDefaults } from '../server/stand-in.ts';
import type { JournearPassportSetting } from '../src/journear/index.tsx';

const DEFAULTS = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_fake' });
const sdkLoads = () => (globalThis as { __fakeHanaLoads?: number }).__fakeHanaLoads ?? 0;
const settle = (ms = 800) => new Promise(r => setTimeout(r, ms));

// A reload starts with an empty custom-element registry; the Stellar Wallets Kit defines its elements again on every
// simulated load, so a second definition of the same name is ignored.
const define = customElements.define.bind(customElements);
customElements.define = (name, ctor, options) => void (customElements.get(name) ? undefined : define(name, ctor, options));

/** What the widget reads for a partner: the stand-in configuration service's answer, with this visitor's cookie. */
function partnerSetting(appId: string, cookie?: string): JournearPassportSetting {
  const answer = answerStandIn(
    {
      method: 'GET',
      url: new URL(`/swaps/widget/config/${appId}`, 'http://localhost:5173'),
      headers: { get: n => (n === 'cookie' ? (cookie ?? null) : null) }, // http: the cookie's plain name
    },
    DEFAULTS,
  );
  expect(answer?.status).toBe(200);
  return (JSON.parse(answer?.body ?? '{}') as { journear: JournearPassportSetting }).journear;
}

let root: Root | undefined;
let names: () => string[] = () => [];

async function loadPage(setting: JournearPassportSetting) {
  vi.resetModules();
  const { createRoot } = await import('react-dom/client');
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
  const { ChainKeys } = await import('@sodax/types');
  const kit = await import('@sodax/wallet-sdk-react');
  const { JournearPassport } = await import('../src/journear/index.tsx');
  let evm: { name: string }[] = [];
  let stellar: { name: string }[] = [];
  names = () => [...evm, ...stellar].map(c => c.name);
  function Probe() {
    evm = kit.useXConnectors({ xChainType: 'EVM' });
    stellar = kit.useXConnectors({ xChainType: 'STELLAR' });
    return null;
  }
  const el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  root.render(
    <QueryClientProvider client={new QueryClient()}>
      <kit.SodaxWalletProvider
        config={{ EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'http://127.0.0.1:1' } } }, STELLAR: {} }}
      >
        <Probe />
        <JournearPassport
          setting={setting}
          environment="sandbox-dev"
          evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
          stellarNetworkPassphrase="Test SDF Network ; September 2015"
        />
      </kit.SodaxWalletProvider>
    </QueryClientProvider>,
  );
}

afterEach(async () => {
  root?.unmount();
  root = undefined;
  await settle(300);
  document.body.replaceChildren();
  localStorage.clear();
});

describe('Partner B with the switch off, as the stand-ins give it', () => {
  it('a new visitor: none of the SDK is loaded, no hidden frame, no wallet in the lists', async () => {
    const setting = partnerSetting('partner-b');
    expect(setting).toEqual({ socialLogin: false, publishableKey: 'pk_test_fake' });
    const before = sdkLoads();
    await loadPage(setting);
    await settle();
    expect(sdkLoads(), 'the SDK was not imported').toBe(before);
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    // The lists did render (the kit's own Stellar wallets are in them), and Journear Passport is not among them.
    expect(names()).toContain('Albedo');
    expect(names()).not.toContain('Journear Passport');
  }, 30_000);

  it("a visitor who flipped Partner B on gets the SDK; another visitor's Partner B stays off", async () => {
    const mine = partnerSetting('partner-b', `${SWITCH_COOKIE}=partner-a:on.partner-b:on`);
    expect(mine.socialLogin).toBe(true);
    const before = sdkLoads();
    await loadPage(mine);
    const end = Date.now() + 5000;
    while (document.querySelectorAll('iframe').length === 0 && Date.now() < end) await settle(20);
    expect(sdkLoads(), 'the SDK was imported').toBe(before + 1);
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    while (!names().includes('Journear Passport') && Date.now() < end) await settle(20);
    expect(names()).toContain('Journear Passport');

    expect(partnerSetting('partner-b').socialLogin).toBe(false);
    expect(partnerSetting('partner-b', `${SWITCH_COOKIE}=partner-b:maybe`).socialLogin).toBe(false);
  }, 30_000);
});
