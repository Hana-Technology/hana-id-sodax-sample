// @vitest-environment happy-dom
// While a signed-in user's wallet is still on its way (`walletLoading`): no address typed in earlier stands in for
// theirs, and logging out says one thing.
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let state: Record<string, unknown> = {};
vi.mock('@hana-id/react', () => ({ useHana: () => ({ addresses: null, unconfirmedAddresses: null, walletLoading: false, error: null, persistence: null, ...state }) }));
vi.mock('../src/progress', () => ({ useProgress: () => ({ markDone: vi.fn() }) }));
const { PreviewProvider, useDemoAddresses } = await import('../src/balances/addresses');
const { ConnectPage } = await import('../src/pages/ConnectPage');

it('never shows a preview address as the signed-in user’s', async () => {
  sessionStorage.setItem('sample.previewAddresses', JSON.stringify({ evm: `0x${'ab'.repeat(20)}`, stellar: `G${'A'.repeat(55)}` }));
  const box = document.createElement('div');
  const root = createRoot(box);
  const Mode = () => useDemoAddresses().mode;
  const show = (s: typeof state) => {
    state = s;
    return act(async () => root.render(createElement(PreviewProvider, null, createElement(Mode))));
  };
  await show({ status: 'logged_out' });
  expect(box.textContent).toBe('preview');
  await act(async () => root.render(null));
  await show({ status: 'logging_in', walletLoading: true });
  expect(box.textContent).toBe('none');
  await act(async () => root.unmount());
});

it('says only that you logged out when you log out before the wallet is there', async () => {
  let reject: (e: Error) => void = () => {};
  const login = () => new Promise((_, r) => (reject = r));
  const logout = async () => reject(Object.assign(new Error('x'), { code: 'login_cancelled', data: { reason: 'logout' } }));
  const box = document.createElement('div');
  const root = createRoot(box);
  const client = { on() {}, off() {}, cancelLogin() {} };
  const show = (s: typeof state) => {
    state = { client, login, logout, ...s };
    return act(async () => root.render(createElement(ConnectPage)));
  };
  const press = (label: string) => act(async () => Array.from(box.querySelectorAll('button')).find((b) => b.textContent?.trim() === label)!.click());
  await show({ status: 'logged_out' });
  await press('Sign in');
  await show({ status: 'logging_in', walletLoading: true });
  await press('Log out');
  await show({ status: 'logged_out' });
  expect(box.textContent).toContain('Logged out of this app');
  expect(box.textContent).not.toContain('cancelled');
  await act(async () => root.unmount());
});
