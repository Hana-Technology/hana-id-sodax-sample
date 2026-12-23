// The widget's button and dialog around a sign-in with Journear Passport, in Sodax's real kit: connected as soon as
// Journear Passport's window has closed, while the wallet (and the kit's own connection) is still on its way. The SDK
// is test/fake-hana.ts, whose two sign-in steps are held here: the window, then the wallet.
import '../src/polyfills.ts';
import { ChainKeys } from '@sodax/types';
import { SodaxWalletProvider, useXAccount, type SodaxWalletConfig } from '@sodax/wallet-sdk-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JournearPassport } from '../src/journear/index.tsx';
import { setJournearShown } from '../src/widget/shown.ts';
import { QuoteAndSign } from '../src/widget/SwapWidget.tsx';
import { ConnectButton, WalletPicker } from '../src/widget/WalletPicker.tsx';
import * as fake from './fake-hana.ts';

vi.mock('../src/widget/quote.ts', async original => ({
  ...(await original<typeof import('../src/widget/quote.ts')>()),
  getQuote: async (amountIn: string) => ({ amountIn, amountOut: '9.9', at: Date.now() }),
}));

const config: SodaxWalletConfig = { EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'http://127.0.0.1:1' } } }, STELLAR: {} };
let root: Root | undefined;
let evm: string | undefined;
let stellar: string | undefined;
function Probe() {
  evm = useXAccount({ xChainType: 'EVM' }).address;
  stellar = useXAccount({ xChainType: 'STELLAR' }).address;
  return null;
}

const text = () => document.body.textContent ?? '';
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes(label));
const spinner = () => document.querySelector('.w-spin, [aria-label*="oading"], [aria-busy="true"]');
const dialog = () => document.querySelector('[role="dialog"]');
const until = (what: string, f: () => unknown) => vi.waitFor(() => expect(f(), what).toBeTruthy(), { timeout: 10_000, interval: 10 });
const press = async (label: string) => {
  await until(`a button "${label}"`, () => button(label));
  button(label)!.click();
};
/** Picks Journear Passport on a chain, and lets its window finish: the wallet is loading. */
const signIn = async (network: string) => {
  await press('Connect wallet');
  await press(network);
  await press(fake.NAME);
  await until('signing in', () => fake.live()[0]?.status === 'logging_in');
  await until('the dialog waits with the window', () => dialog()?.textContent?.includes('Continue in the window'));
  expect(button('Connected')).toBeUndefined();
  fake.signInStep();
  await until('the wallet is loading', () => fake.live()[0]?.walletLoading);
  await until('connected', () => button('Connected'));
};

beforeEach(() => {
  localStorage.clear();
  fake.signInPace.hold = true;
  setJournearShown(true);
  const el = document.body.appendChild(document.createElement('div'));
  root = createRoot(el);
  root.render(
    <QueryClientProvider client={new QueryClient()}>
      <SodaxWalletProvider config={config}>
        <Probe />
        <ConnectButton />
        <WalletPicker />
        <QuoteAndSign partnerName="Partner A" journearLost="" />
        <JournearPassport
          setting={{ socialLogin: true, publishableKey: 'pk_test_fake' }}
          environment="sandbox-dev"
          evmChains={[{ id: 84532, rpcUrl: 'https://sepolia.base.org' }]}
          stellarNetworkPassphrase="Test SDF Network ; September 2015"
        />
      </SodaxWalletProvider>
    </QueryClientProvider>,
  );
});
afterEach(async () => {
  fake.signInPace.hold = false;
  for (let i = 0; i < 4; i++) fake.signInStep();
  root?.unmount();
  await until('the wallet is gone', () => fake.live().length === 0);
  document.body.innerHTML = '';
});

describe('signed in the moment Journear Passport’s window closes', () => {
  it.each([['Base, Ethereum', () => evm, fake.ADDRESS], ['Stellar', () => stellar, fake.STELLAR_ADDRESS]] as const)(
    '%s: connected with no dialog and no word about loading, and it stays so when the kit connects',
    async (network, address, expected) => {
      await signIn(network);
      expect(address(), 'the kit itself is not connected yet').toBeUndefined();
      expect(dialog()).toBeNull();
      expect(spinner(), 'nothing says it is still loading').toBeNull();
      await until('the button can be pressed at once', () => button('Sign to confirm')?.disabled === false);
      expect(text()).not.toMatch(/loading|waiting|continue in/i);
      // From here to the kit's own connection, never back to "Connect wallet" and never the dialog again.
      const slips: string[] = [];
      const watch = new MutationObserver(() => {
        if (button('Connect wallet')) slips.push('Connect wallet');
        if (dialog()) slips.push('dialog');
      });
      watch.observe(document.body, { childList: true, subtree: true, characterData: true });
      fake.signInStep();
      await until('the kit is connected', () => address() === expected);
      watch.disconnect();
      expect(slips).toEqual([]);
      expect(button('Connected')).toBeDefined();
    },
    30_000,
  );

  it('shows a returning user’s short addresses at once, never the full ones', async () => {
    await signIn('Base, Ethereum');
    fake.live()[0]!.sendEarly();
    await press('Connected');
    await until('the short address', () => text().includes('0x1111…1111'));
    expect(document.body.innerHTML).not.toContain(fake.ADDRESS);
    expect(document.body.innerHTML).not.toContain(fake.STELLAR_ADDRESS);
    expect(document.querySelector('.w-menu-coming')).not.toBeNull();
    expect(button('Connect another chain')).toBeUndefined();
  }, 30_000);

  it.each(['Base, Ethereum', 'Stellar'])('%s: Sign to confirm pressed during the wait opens the window in the click, and signs once', async network => {
    await signIn(network);
    await until('ready to press', () => button('Sign to confirm')?.disabled === false);
    button('Sign to confirm')!.click();
    const client = fake.live()[0]!;
    expect(client.prepared, 'opened in the click itself').toEqual([{ waiting: true, cancelled: false }]);
    await until('waiting', () => button('Waiting for the signature…')?.disabled);
    expect(text()).not.toContain('Signed by');
    fake.signInStep();
    await until('signed', () => text().includes('Signed by Journear Passport'));
    expect(client.prepared, 'one window').toHaveLength(1);
    await until('ready again', () => button('Sign to confirm')?.disabled === false);
  }, 30_000);

  it('never signs an old amount: no press while a new amount’s quote is on its way, no new amount after the press', async () => {
    await signIn('Base, Ethereum');
    await until('ready to press', () => button('Sign to confirm')?.disabled === false);
    const input = document.querySelector<HTMLInputElement>('#w-amount')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '99');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await until('not yet', () => button('Sign to confirm')?.disabled);
    button('Sign to confirm')!.click();
    expect(fake.live()[0]!.prepared, 'nothing opened').toHaveLength(0);
    await until('the new quote is there', () => button('Sign to confirm')?.disabled === false);
    button('Sign to confirm')!.click();
    await until('the amount is fixed', () => input.disabled);
    fake.signInStep();
    await until('signed', () => text().includes('Signed by Journear Passport'));
    await until('the amount is free again', () => !input.disabled);
  }, 30_000);

  it('a press during the wait is dropped when the user disconnects: the window goes, and a later sign-in signs nothing', async () => {
    await signIn('Base, Ethereum');
    await until('ready to press', () => button('Sign to confirm')?.disabled === false);
    button('Sign to confirm')!.click();
    await press('Connected');
    await press('Disconnect');
    await until('the window is closed', () => fake.live()[0]?.prepared[0]?.cancelled);
    await until('signed out', () => button('Connect wallet'));
    expect(text(), 'nothing to say').not.toContain('That didn’t go through');
    fake.signInStep(); // the ended sign-in's own last step
    await signIn('Base, Ethereum');
    fake.signInStep();
    await until('connected again', () => evm === fake.ADDRESS);
    await new Promise(r => setTimeout(r, 100));
    expect(text()).not.toContain('Signed by');
  }, 30_000);

  it('Escape closes the menu during the wait, and the kit still connects', async () => {
    await signIn('Base, Ethereum');
    await press('Connected');
    await until('the menu', () => document.querySelector('[role="menu"]'));
    for (const target of [document, window]) target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await until('no menu', () => !document.querySelector('[role="menu"]'));
    expect(button('Connected')).toBeDefined();
    fake.signInStep();
    await until('the kit is connected', () => evm === fake.ADDRESS);
    await press('Connected');
    await until('the same short address as the early one', () => text().includes('0x1111…1111'));
  }, 30_000);

  it('a lost link during the wait leaves nobody signed in', async () => {
    await signIn('Base, Ethereum');
    fake.live()[0]!.loseLink();
    await until('not connected', () => button('Connect wallet'));
    expect(spinner()).toBeNull();
  }, 30_000);

  it('Disconnect ends the sign-in while the wallet loads, with no error to read', async () => {
    await signIn('Base, Ethereum');
    await press('Connected');
    await press('Disconnect');
    await until('signed out', () => button('Connect wallet'));
    await until('the SDK agrees', () => fake.live()[0]?.status === 'logged_out');
    expect(dialog()).toBeNull();
    expect(evm).toBeUndefined();
    fake.signInStep();
    await new Promise(r => setTimeout(r, 50));
    expect(evm, 'the ended sign-in connects nothing').toBeUndefined();
  }, 30_000);

  it('a sign-in that fails after the window closed says so in the dialog', async () => {
    await signIn('Base, Ethereum');
    fake.live()[0]!.cancelLogin();
    await until('the error', () => dialog()?.textContent?.includes('That didn’t work'));
    expect(button('Connect wallet')).toBeDefined();
  }, 30_000);
});
