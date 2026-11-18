import { HanaError, ProviderRpcError, type HanaDisconnect } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { describeError, disconnectHint, SIGNED_OUT_HINT } from '../src/hana/errors';
import { SignedOutNoticeView } from '../src/ui/SignedOutNotice';

const SIGNED_OUT = 'You were signed out on this device (from Passport Home, another tab or another device). Sign in again.';
// SDK 0.5.0: Journear's own sentences (`userMessage`), shown as they are.
const SIGNED_OUT_ERROR = 'You were signed out of Journear Passport on this device. Sign in again.';
const LOST = 'The connection to Journear Passport was lost. Reload the page and try again.';

describe('signed out by Journear (4900 with reason signed_out)', () => {
  it('has the plain message', () => {
    expect(SIGNED_OUT_HINT).toBe(SIGNED_OUT);
  });

  it('a request refused for it asks for a new sign-in, not a reload: the SDK’s userMessage (HanaError and EIP-1193)', () => {
    for (const e of [
      new HanaError(4900, 'This session was signed out', { reason: 'signed_out' }),
      new ProviderRpcError(4900, 'This session was signed out', { code: 4900, reason: 'signed_out' }),
    ]) {
      const info = describeError(e);
      expect(info).toMatchObject({ code: '4900', reason: 'signed_out', hint: SIGNED_OUT_ERROR, demoBusy: false, limit: null });
    }
  });

  it('a plain 4900 keeps its message', () => {
    expect(describeError(new HanaError(4900, 'The Hana vault is disconnected')).hint).toBe(LOST);
    expect(describeError(new ProviderRpcError(4900, 'gone', { code: 4900 })).hint).toBe(LOST);
    // Another reason on a 4900 doesn't borrow the signed-out words.
    expect(describeError(new HanaError(4900, 'gone', { reason: 'something_else' })).hint).toBe(LOST);
  });

  it('the disconnect event: the notice for reason signed_out, nothing without a reason', () => {
    const signedOut: HanaDisconnect = { code: 4900, reason: 'signed_out' };
    expect(disconnectHint(signedOut)).toBe(SIGNED_OUT);
    expect(disconnectHint({ code: 4900 })).toBeNull();
  });

  it('shows the notice with a way back to Connect, and nothing for null', () => {
    const html = renderToStaticMarkup(createElement(SignedOutNoticeView, { hint: disconnectHint({ code: 4900, reason: 'signed_out' }) }));
    expect(html).toContain('role="status"');
    expect(html).toContain('<b>Signed out.</b>');
    // Journear Passport's message, so a Journear alert in its own scope (src/journear/journear.css).
    expect(html).toContain('class="jp-scope"');
    expect(html).toContain('class="jp-alert jp-alert-info"');
    expect(html).not.toContain('class="notice"');
    expect(html).not.toContain('aria-label="Dismiss"'); // goes away on sign-in, nothing to dismiss
    expect(html).toContain(SIGNED_OUT);
    expect(html).toContain('href="#/connect"');
    expect(renderToStaticMarkup(createElement(SignedOutNoticeView, { hint: null }))).toBe('');
  });
});
