import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { supportIdFromSub } from '@hana-id/core/support-id';
import { hasBackend, NO_BACKEND_NOTE } from '../src/identity/backend';
import { decodeForDisplay } from '../src/identity/jwt';
import { VerifyPanel } from '../src/pages/IdentityPage';

describe('supportIdFromSub (from @hana-id/core)', () => {
  it('gives the guide’s test vector', () => {
    expect(supportIdFromSub('u1_ASNFZ4mrze8BI0VniavN7w')).toBe('HANA-04HM-ASW9');
  });

  it('throws a TypeError for anything that is not a sub', () => {
    expect(() => supportIdFromSub('did:privy:abc')).toThrow(TypeError);
  });
});

describe('decodeForDisplay', () => {
  it('decodes header and claims without verifying', () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = `${enc({ alg: 'ES256', typ: 'hana-identity+jwt' })}.${enc({ sub: 'u1_x', wallets: [] })}.sig`;
    expect(decodeForDisplay(token)).toEqual({ header: { alg: 'ES256', typ: 'hana-identity+jwt' }, claims: { sub: 'u1_x', wallets: [] } });
  });

  it('rejects something that is not a JWS', () => {
    expect(() => decodeForDisplay('nope')).toThrow(/three/);
  });
});

describe('hasBackend (VITE_HAS_BACKEND)', () => {
  it('unset: on under the dev server, off in a production build', () => {
    expect(hasBackend({ DEV: true })).toBe(true);
    expect(hasBackend({ DEV: false })).toBe(false);
    expect(hasBackend({ DEV: false, VITE_HAS_BACKEND: '' })).toBe(false);
    expect(hasBackend({})).toBe(false);
  });

  it('set: it decides, either way', () => {
    for (const v of ['true', 'TRUE', '1', 'on', 'yes', ' true ']) expect(hasBackend({ DEV: false, VITE_HAS_BACKEND: v })).toBe(true);
    for (const v of ['false', 'False', '0', 'off', 'no']) expect(hasBackend({ DEV: true, VITE_HAS_BACKEND: v })).toBe(false);
  });

  it('anything else falls back to the default', () => {
    expect(hasBackend({ DEV: true, VITE_HAS_BACKEND: 'maybe' })).toBe(true);
    expect(hasBackend({ DEV: false, VITE_HAS_BACKEND: 'maybe' })).toBe(false);
  });
});

describe('the "Verify it on your backend" step', () => {
  const render = (has: boolean) =>
    renderToStaticMarkup(createElement(VerifyPanel, { hasBackend: has, identityToken: 'a.b.c', refresh: async () => null }));

  it('with a backend: offers "Send to backend"', () => {
    const html = render(true);
    expect(html).toContain('Send to backend');
    expect(html).toContain('npm run server');
    expect(html).not.toContain('no backend');
  });

  it('without one: a note instead of the button, and the server code stays', () => {
    const html = render(false);
    expect(html).not.toContain('Send to backend');
    expect(html).not.toContain('<button type="button" class="btn');
    expect(html).toContain('data-tone="info"');
    expect(html).toContain('This hosted demo has no backend');
    expect(html).toContain('jwtVerify');
    expect(NO_BACKEND_NOTE).toMatch(/README shows how to verify it on a server/);
  });
});
