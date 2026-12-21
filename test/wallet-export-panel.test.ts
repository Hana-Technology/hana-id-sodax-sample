// @vitest-environment happy-dom
// The Wallet page's export panel in a DOM, with `useHana` mocked: which export each button calls, and that a failure
// reaches the notice (src/pages/WalletPage.tsx, ExportPanel and exportStarter).
import { HanaError } from '@hana-id/web';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hana = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@hana-id/react', () => ({ useHana: () => hana.value }));

import { ExportPanel, exportStarter } from '../src/pages/WalletPage';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SOL = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const SUI = `0x${'ab'.repeat(32)}`;

let root: Root;
let host: HTMLElement;

function setup(over: { client?: unknown; reactExport?: ReturnType<typeof vi.fn>; clientExport?: ReturnType<typeof vi.fn> } = {}) {
  const reactExport = over.reactExport ?? vi.fn(() => Promise.resolve(null));
  const clientExport = over.clientExport ?? vi.fn(() => Promise.resolve(null));
  hana.value = {
    exportKey: reactExport,
    client: 'client' in over ? over.client : { exportKey: clientExport },
    addresses: { evm: '0x1', stellar: 'G1', solana: SOL, sui: SUI },
    supportId: 'HANA-ABCD-EFGH',
  };
  return { reactExport, clientExport };
}

async function mount() {
  await act(async () => root.render(createElement(ExportPanel)));
}

async function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === label);
  if (!button) throw new Error(`no button "${label}"`);
  await act(async () => {
    button.click();
    await new Promise((r) => setTimeout(r, 0));
  });
}

const notice = () => host.textContent ?? '';

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('ExportPanel routes each chain to its export', () => {
  it.each([
    ['Export EVM key', 'evm'],
    ['Export Stellar key', 'stellar'],
  ])('%s calls React’s exportKey', async (label, chain) => {
    const { reactExport, clientExport } = setup();
    await mount();
    await click(label);
    expect(reactExport).toHaveBeenCalledExactlyOnceWith(chain);
    expect(clientExport).not.toHaveBeenCalled();
  });

  it.each([
    ['Export Solana key', 'solana'],
    ['Export Sui key', 'sui'],
  ])('%s calls the client’s exportKey', async (label, chain) => {
    const { reactExport, clientExport } = setup();
    await mount();
    await click(label);
    expect(clientExport).toHaveBeenCalledExactlyOnceWith(chain);
    expect(reactExport).not.toHaveBeenCalled();
  });
});

describe('ExportPanel shows a failure in the notice', () => {
  it.each(['Export EVM key', 'Export Solana key'])('a non-4001 failure from %s', async (label) => {
    const fail = vi.fn(() => Promise.reject(new HanaError('rate_limited', 'Too many requests')));
    setup({ reactExport: fail, clientExport: fail });
    await mount();
    expect(notice()).not.toContain('The key wasn’t exported.');
    await click(label);
    expect(notice()).toContain('The key wasn’t exported.');
    expect(notice()).toContain('Key exports are limited to 3 an hour for each wallet.');
  });

  it('a 4001 (the user rejected or closed the window) shows nothing', async () => {
    const fail = vi.fn(() => Promise.reject(new HanaError(4001, 'User rejected', { reason: 'rejected' })));
    setup({ reactExport: fail, clientExport: fail });
    await mount();
    await click('Export Sui key');
    await click('Export Stellar key');
    expect(notice()).not.toContain('The key wasn’t exported.');
  });

  it('a Solana or Sui click with no client yet fails visibly, with the SDK’s 4900 sentence', async () => {
    const { reactExport } = setup({ client: null });
    await mount();
    await click('Export Solana key');
    expect(reactExport).not.toHaveBeenCalled();
    expect(notice()).toContain('The key wasn’t exported.');
    expect(notice()).toContain(new HanaError(4900, 'x').userMessage);
  });
});

describe('exportStarter', () => {
  it('reports a missing client as 4900, and calls nothing', () => {
    const onError = vi.fn();
    const exportKey = vi.fn(() => Promise.resolve(null));
    exportStarter({ exportKey, client: null }, onError)('sui');
    expect(exportKey).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledOnce();
    expect((onError.mock.calls[0]![0] as HanaError).code).toBe(4900);
  });
});
