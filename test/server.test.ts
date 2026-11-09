// The backend against a local issuer: a real ES256 key, a real JWKS over HTTP, real tokens. No Hana call.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { calculateJwkThumbprint, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { createHanaVerifier } from '../server/verify.ts';

const APP_ID = 'app_sample';
let issuer = '';
let jwksServer: Server;
let key: CryptoKey;
let jwk: JWK;
let thumbprint = '';
const SUB = 'u1_AAAAAAAAAAAAAAAAAAAAAA';

beforeAll(async () => {
  const pair = await generateKeyPair('ES256', { extractable: true });
  key = pair.privateKey;
  jwk = await exportJWK(pair.publicKey);
  thumbprint = await calculateJwkThumbprint(jwk);
  jwk = { ...jwk, kid: thumbprint, alg: 'ES256', use: 'sig' };
  jwksServer = createServer((req, res) => {
    res.writeHead(req.url === '/v1/identity/jwks.json' ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwksServer.listen(0, '127.0.0.1', r));
  issuer = `http://127.0.0.1:${(jwksServer.address() as AddressInfo).port}/v1/identity`;
});

afterAll(() => new Promise<void>((r) => jwksServer.close(() => r())));

function token(over: { aud?: string; typ?: string; exp?: number; iss?: string } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: 's1_x', wallets: [{ chain: 'evm', address: '0xabc' }], login_methods: ['google'] })
    .setProtectedHeader({ alg: 'ES256', typ: over.typ ?? 'hana-identity+jwt', kid: thumbprint })
    .setIssuer(over.iss ?? issuer)
    .setAudience(over.aud ?? APP_ID)
    .setSubject(SUB)
    .setIssuedAt(now)
    .setExpirationTime(over.exp ?? now + 600)
    .sign(key);
}

describe('verifyHanaIdentityToken', () => {
  it('accepts a good token and returns the identity', async () => {
    const v = createHanaVerifier({ issuer, appId: APP_ID, pins: [thumbprint] });
    const id = await v.verifyHanaIdentityToken(await token());
    expect(id).toMatchObject({ userId: SUB, sessionId: 's1_x', loginMethods: ['google'], email: null });
  });

  it('refuses another app, another typ, another issuer, an unpinned key', async () => {
    const v = createHanaVerifier({ issuer, appId: APP_ID, pins: [] });
    await expect(v.verifyHanaIdentityToken(await token({ aud: 'app_other' }))).rejects.toMatchObject({ code: 'invalid' });
    await expect(v.verifyHanaIdentityToken(await token({ typ: 'JWT' }))).rejects.toMatchObject({ code: 'invalid' });
    await expect(v.verifyHanaIdentityToken(await token({ iss: 'https://evil.example/v1/identity' }))).rejects.toMatchObject({ code: 'invalid' });
    const pinned = createHanaVerifier({ issuer, appId: APP_ID, pins: ['not-this-key'] });
    await expect(pinned.verifyHanaIdentityToken(await token())).rejects.toMatchObject({ code: 'invalid' });
  });

  it('says expired for an expired token', async () => {
    const v = createHanaVerifier({ issuer, appId: APP_ID, pins: [] });
    const old = await token({ exp: Math.floor(Date.now() / 1000) - 120 });
    await expect(v.verifyHanaIdentityToken(old)).rejects.toMatchObject({ code: 'expired' });
  });
});

describe('POST /api/session', () => {
  async function call(handle: ReturnType<typeof createApp>, auth?: string) {
    const server = createServer((req, res) => void handle(req, res));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/session`, { method: 'POST', headers: auth ? { authorization: auth } : {} });
      return { status: res.status, body: (await res.json()) as Record<string, any> };
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }

  it('answers with the verified identity and its Support ID', async () => {
    const r = await call(createApp({ issuer, appId: APP_ID, pins: [thumbprint] }), `Bearer ${await token()}`);
    expect(r.status).toBe(200);
    expect(r.body.identity).toMatchObject({ userId: SUB, supportId: 'HANA-0000-0000', email: null, pinned: true });
  });

  it('401s a bad token, 400s a missing one, 500s without an app id', async () => {
    expect((await call(createApp({ issuer, appId: APP_ID, pins: [] }), `Bearer ${await token({ aud: 'x' })}`)).body).toEqual({ error: 'invalid' });
    expect((await call(createApp({ issuer, appId: APP_ID, pins: [] }))).status).toBe(400);
    expect((await call(createApp({ issuer, appId: '', pins: [] }), 'Bearer x')).body.error).toBe('server_not_configured');
  });
});

describe('createHanaVerifier', () => {
  it('refuses to start without an app id (jose would skip the aud check)', () => {
    expect(() => createHanaVerifier({ issuer, appId: '', pins: [] })).toThrow(/appId/);
  });
});
