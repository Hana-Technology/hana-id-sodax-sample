import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let state: Record<string, unknown> = {};
vi.mock('@hana-id/react', () => ({
  useHana: () => ({ addresses: null, unconfirmedAddresses: null, status: 'logged_out', walletLoading: false, error: null, persistence: null, login: vi.fn(), logout: vi.fn(), client: { on: () => () => {} }, ...state }),
}));
vi.mock('../src/progress', () => ({ useProgress: () => ({ markDone: vi.fn() }) }));

const { ConnectPage, loginOptions } = await import('../src/pages/ConnectPage');

// The app's settings at Journear decide what the sign-in window offers, so the page names no method: an email-only app
// goes straight to the email step, and an app with more than one shows Journear's own choice.
describe('Connect: one button, whatever sign-in the app has', () => {
  it('asks for no method, only passing on an address the user typed', () => {
    expect(loginOptions('')).toBeUndefined();
    expect(loginOptions('  ')).toBeUndefined();
    expect(loginOptions(' ada@example.com ')).toEqual({ emailHint: 'ada@example.com' });
  });

  it('shows one Sign in button and names no sign-in provider', () => {
    const html = renderToStaticMarkup(createElement(ConnectPage));
    expect(html.match(/<button[^>]*btn-primary[^>]*>\s*Sign in\s*<\/button>/g)).toHaveLength(1);
    expect(html).not.toMatch(/google/i);
    expect(html).not.toContain('Continue with');
  });
});

describe('Connect: a returning user’s wallet, before the sign-in ends', () => {
  const evm = { display: '0xabab…abab', readOnlyAddress: `0x${'ab'.repeat(20)}` };
  const html = (s: typeof state) => {
    state = s;
    try {
      return renderToStaticMarkup(createElement(ConnectPage));
    } finally {
      state = {};
    }
  };

  /** What a person reads: no tags, nothing only a screen reader gets. */
  const seen = (page: string) => page.replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<span class="visually-hidden">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, ' ');

  it('says signed in once Journear’s window has closed, with the wallet’s short form and no word about loading', () => {
    const page = html({ status: 'logging_in', walletLoading: true, unconfirmedAddresses: { evm } });
    expect(seen(page)).toContain('You’re signed in.');
    expect(seen(page)).toContain('0xabab…abab');
    expect(seen(page)).toContain('See your wallet');
    expect(seen(page)).toContain('Log out');
    expect(seen(page)).not.toMatch(/loading your|creating your|almost ready|cancel sign-in|preparing/i);
    expect(page).toContain('aria-label="Still loading"');
    expect(page).not.toContain(evm.readOnlyAddress);
  });

  it('says signed in to a first-time user too, before there is a wallet to show', () => {
    const page = html({ status: 'logging_in', walletLoading: true });
    expect(seen(page)).toContain('You’re signed in.');
    expect(page).toContain('skeleton');
    expect(page).not.toContain('wallet-peek');
  });

  it('is not signed in while Journear’s window still waits for the user', () => {
    const page = html({ status: 'logging_in', walletLoading: false });
    expect(seen(page)).not.toContain('You’re signed in.');
    expect(seen(page)).toContain('Cancel sign-in');
  });

  it('shows none when nothing came early, or once a sign-in that failed dropped it', () => {
    expect(html({ status: 'logging_in' })).not.toContain('wallet-peek');
    expect(html({ status: 'logged_out' })).not.toContain('wallet-peek');
  });

  it('keeps an early wallet from being selected (it is not for copying yet)', () => {
    expect(readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')).toMatch(/\.wallet-peek\[data-confirmed='false'\] \{[^}]*\suser-select: none;/);
  });
});

describe('the other pages while the wallet follows', () => {
  it('never ask a signed-in user to sign in', async () => {
    const { SignInFirst } = await import('../src/ui/SignInFirst');
    const page = (s: typeof state) => {
      state = s;
      const h = renderToStaticMarkup(createElement(SignInFirst, { what: 'sign' }));
      state = {};
      return h;
    };
    expect(page({ status: 'logging_in', walletLoading: true })).not.toContain('Go to Connect');
    expect(page({ status: 'logged_out' })).toContain('Go to Connect');
  });
});
