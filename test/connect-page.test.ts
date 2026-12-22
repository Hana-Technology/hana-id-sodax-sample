import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@hana-id/react', () => ({
  useHana: () => ({ status: 'logged_out', walletLoading: false, error: null, persistence: null, login: vi.fn(), logout: vi.fn(), client: { on: () => () => {} } }),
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
