// @vitest-environment node
// The two ways the stand-ins are served: the hosted copy's Worker (server/worker.ts, with real Request and Response
// objects and a stand-in for its static assets) and the local servers' middleware (server/node.ts, over a real HTTP
// server). Also the Worker's config (wrangler.jsonc): nothing about anyone's Cloudflare account in it.
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { standInMiddleware } from '../server/node.ts';
import { SECURITY_HEADERS, STAND_IN_PREFIXES, SWITCH_COOKIE, partnerDefaults, type Partner } from '../server/stand-in.ts';
import { createWorker, type Env } from '../server/worker.ts';

const DEFAULTS = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_fake' });
const HOST = 'https://demo.example';

/** The Worker's static assets: the page, one script, and 404 for the rest. Records what it was asked for. */
function assets() {
  const asked: string[] = [];
  const env: Env = {
    ASSETS: {
      async fetch(request: Request) {
        const path = new URL(request.url).pathname;
        asked.push(path);
        if (path === '/' || path === '/index.html')
          return new Response('<!doctype html><title>demo</title>', { headers: { 'content-type': 'text/html' } });
        if (path === '/assets/index-abc.js')
          return new Response('export {}', { headers: { 'content-type': 'text/javascript', etag: '"abc"' } });
        return new Response('Not found', { status: 404 });
      },
    },
  };
  return { env, asked };
}

describe('the hosted copy (Worker)', () => {
  const worker = createWorker(DEFAULTS, { wait: false });

  it("if ever sent a page file (wrangler.jsonc sends it only the stand-ins), serves it from its assets with the same headers", async () => {
    const { env, asked } = assets();
    for (const path of ['/', '/assets/index-abc.js', '/nothing-here']) {
      const r = await worker.fetch(new Request(`${HOST}${path}`), env);
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(r.headers.get(k), `${path} ${k}`).toBe(v);
      expect(r.headers.get('content-security-policy')).toBeNull();
      expect(r.headers.get('cross-origin-opener-policy')).toBeNull();
    }
    expect(asked).toEqual(['/', '/assets/index-abc.js', '/nothing-here']);
    const js = await worker.fetch(new Request(`${HOST}/assets/index-abc.js`), env);
    expect(js.headers.get('content-type')).toBe('text/javascript');
    expect(js.headers.get('etag')).toBe('"abc"');
    expect(await js.text()).toBe('export {}');
    expect((await worker.fetch(new Request(`${HOST}/nothing-here`), env)).status).toBe(404);
  });

  it('answers the stand-ins itself, never from its assets, with the same shapes as the local server', async () => {
    const { env, asked } = assets();
    const partners = await worker.fetch(new Request(`${HOST}/__demo/partners`), env);
    expect(partners.status).toBe(200);
    expect(await partners.json()).toEqual(DEFAULTS);
    const config = await worker.fetch(new Request(`${HOST}/swaps/widget/config/partner-b`), env);
    expect(await config.json()).toMatchObject({ appId: 'partner-b', journear: { socialLogin: false, publishableKey: 'pk_test_fake' } });
    for (const r of [partners, config]) {
      expect(r.headers.get('cache-control')).toBe('no-store');
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(r.headers.get(k)).toBe(v);
    }
    expect((await worker.fetch(new Request(`${HOST}/swaps/other`), env)).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it("keeps each visitor's switches in their own cookie (Secure on https), and keeps nothing itself", async () => {
    const { env } = assets();
    const flip = await worker.fetch(
      new Request(`${HOST}/__demo/switch?appId=partner-b&on=true`, {
        method: 'POST',
        headers: { origin: HOST, 'sec-fetch-site': 'same-origin' },
      }),
      env,
    );
    expect(flip.status).toBe(200);
    const set = flip.headers.get('set-cookie') ?? '';
    expect(set).toMatch(new RegExp(`^__Host-${SWITCH_COOKIE}=partner-a:on\\.partner-b:on; .*HttpOnly; SameSite=Strict; Secure$`));
    const cookie = set.split(';')[0] ?? '';

    const mine = await worker.fetch(new Request(`${HOST}/swaps/widget/config/partner-b`, { headers: { cookie } }), env);
    expect(await mine.json()).toMatchObject({ journear: { socialLogin: true } });
    const someoneElse = await worker.fetch(new Request(`${HOST}/swaps/widget/config/partner-b`), env);
    expect(await someoneElse.json()).toMatchObject({ journear: { socialLogin: false } });
  });

  it('refuses a flip from another site, and other methods', async () => {
    const { env } = assets();
    const cross = await worker.fetch(
      new Request(`${HOST}/__demo/switch?appId=partner-b&on=true`, {
        method: 'POST',
        headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      }),
      env,
    );
    expect(cross.status).toBe(403);
    expect(cross.headers.get('set-cookie')).toBeNull();
    const put = await worker.fetch(new Request(`${HOST}/__demo/partners`, { method: 'PUT', body: '{}' }), env);
    expect(put.status).toBe(405);
    expect(put.headers.get('allow')).toBe('GET');
  });

  it('waits before answering the configuration service, as the local server does', async () => {
    const { env } = assets();
    const slow = createWorker(DEFAULTS);
    const t = Date.now();
    await slow.fetch(new Request(`${HOST}/swaps/widget/config/partner-a`), env);
    expect(Date.now() - t).toBeGreaterThanOrEqual(750);
    const t2 = Date.now();
    await slow.fetch(new Request(`${HOST}/__demo/partners`), env);
    expect(Date.now() - t2).toBeLessThan(500);
  });
});

describe('the local servers (npm run dev, vite preview)', () => {
  let server: Server;
  let base = '';
  beforeAll(async () => {
    const handle = standInMiddleware(DEFAULTS, { wait: false });
    server = createServer((req, res) =>
      handle(req, res, () => {
        res.statusCode = 299; // "passed on": the page's own files
        res.end('next');
      }),
    );
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>(r => server.close(() => r())));

  it('answers the stand-ins and passes everything else on', async () => {
    expect(await (await fetch(`${base}/__demo/partners`)).json()).toEqual(DEFAULTS);
    expect((await fetch(`${base}/`)).status).toBe(299);
    expect((await fetch(`${base}/assets/x.js`)).status).toBe(299);
    const r = await fetch(`${base}/swaps/widget/config/partner-a`);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(r.headers.get(k)).toBe(v);
  });

  it("a flip from the page sets this browser's cookie (not Secure on http); other browsers keep the starting values", async () => {
    const flip = await fetch(`${base}/__demo/switch?appId=partner-a&on=false`, {
      method: 'POST',
      headers: { origin: base, 'sec-fetch-site': 'same-origin' },
    });
    expect(flip.status).toBe(200);
    const set = flip.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/SameSite=Strict$/);
    const cookie = set.split(';')[0] ?? '';
    const mine = (await (await fetch(`${base}/__demo/partners`, { headers: { cookie } })).json()) as Partner[];
    expect(mine.map(p => p.socialLogin)).toEqual([false, false]);
    const fresh = (await (await fetch(`${base}/__demo/partners`)).json()) as Partner[];
    expect(fresh.map(p => p.socialLogin)).toEqual([true, false]);
  });

  it('refuses a flip from another site', async () => {
    const r = await fetch(`${base}/__demo/switch?appId=partner-b&on=true`, {
      method: 'POST',
      headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    });
    expect(r.status).toBe(403);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  it('waits before answering the configuration service, unless told not to', async () => {
    const slow = createServer((req, res) => standInMiddleware(DEFAULTS)(req, res, () => res.end()));
    await new Promise<void>(r => slow.listen(0, '127.0.0.1', r));
    try {
      const t = Date.now();
      await fetch(`http://127.0.0.1:${(slow.address() as AddressInfo).port}/swaps/widget/config/partner-a`);
      expect(Date.now() - t).toBeGreaterThanOrEqual(750);
    } finally {
      await new Promise<void>(r => slow.close(() => r()));
    }
  });
});

describe("the Worker's config (wrangler.jsonc)", () => {
  const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  // JSONC: drop whole-line comments, then parse.
  const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, '')) as Record<string, unknown>;

  it('one Worker with a neutral name, the built page as its assets, the Worker run only for the stand-ins', () => {
    expect(config.name).toBe('journear-sodax-wallet-kit-demo');
    expect(config.main).toBe('server/index.ts');
    expect(config.assets).toEqual({ directory: './dist', binding: 'ASSETS', run_worker_first: ['/__demo/*', '/swaps/*'] });
    // The same addresses the stand-ins answer: page files are served free by Cloudflare, with dist/_headers.
    expect((config.assets as { run_worker_first: string[] }).run_worker_first).toEqual(STAND_IN_PREFIXES.map(p => `${p}*`));
  });

  it("nothing about anyone's Cloudflare account or addresses, and nothing to provision", () => {
    for (const k of ['account_id', 'routes', 'route', 'vars', 'kv_namespaces', 'd1_databases', 'durable_objects', 'r2_buckets'])
      expect(config, k).not.toHaveProperty(k);
    expect(text).not.toMatch(/workers\.dev|account_id|@[a-z0-9-]+\.[a-z]/i);
  });
});
