// The stand-in portal (src/demo/Portal.tsx) against the stand-ins (server/stand-in.ts) through a fake fetch with a
// cookie jar: one flip at a time (every switch waits while one is in flight, so a quick second flip can't undo the
// first), and plain words in the log when a flip is refused, can't reach the server, or isn't kept by the browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot, type Root } from 'react-dom/client';
import { answerStandIn, partnerDefaults } from '../server/stand-in.ts';
import { clearLog, logEntries } from '../src/demo/log.ts';
import { Portal } from '../src/demo/Portal.tsx';

const ORIGIN = 'http://localhost:5173';
const DEFAULTS = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_fake' });

type Server = {
  /** false: the browser refuses to keep cookies. */
  keepCookies: boolean;
  /** Set to make the next POST wait until `release()`. */
  hold?: Promise<void>;
  /** Answer the next POST with this status instead. */
  refuseNext?: number;
  /** The next POST fails as a network error. */
  failNext?: boolean;
  posts: number;
};
let server: Server;
let jar = '';

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), ORIGIN);
  const method = init?.method ?? 'GET';
  return (async () => {
    if (method === 'POST') {
      server.posts++;
      if (server.hold) await server.hold;
      if (server.failNext) {
        server.failNext = false;
        throw new TypeError('Failed to fetch');
      }
      if (server.refuseNext) {
        const status = server.refuseNext;
        server.refuseNext = undefined;
        return new Response('{}', { status });
      }
    }
    // What the browser sends: its cookie, and for a POST from the page, Origin and Sec-Fetch-Site.
    const headers = new Map<string, string>();
    if (jar) headers.set('cookie', jar);
    if (method === 'POST') {
      headers.set('origin', ORIGIN);
      headers.set('sec-fetch-site', 'same-origin');
    }
    const a = answerStandIn({ method, url, headers: { get: n => headers.get(n) ?? null } }, DEFAULTS);
    if (!a) return new Response('not found', { status: 404 });
    const set = a.headers['set-cookie'];
    if (set && server.keepCookies) jar = set.split(';')[0] ?? '';
    return new Response(a.body, { status: a.status });
  })();
}

let root: Root | undefined;
let changed: string[] = [];
const sw = (appId: string) => document.getElementById(`switch-${appId}`) as HTMLButtonElement | null;
const texts = () => logEntries().map(e => e.text);
async function until(what: string, ok: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what} (log: ${JSON.stringify(texts())})`);
    await new Promise(r => setTimeout(r, 10));
  }
}

async function mount() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
  root.render(<Portal current="partner-b" onChanged={id => changed.push(id)} />);
  await until('the switches', () => sw('partner-a') !== null && sw('partner-b') !== null);
}

beforeEach(() => {
  server = { keepCookies: true, posts: 0 };
  jar = '';
  changed = [];
  clearLog();
  vi.stubGlobal('fetch', fakeFetch);
});
afterEach(() => {
  root?.unmount();
  root = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the stand-in portal', () => {
  it('a flip that works: the switch shows it, the log says so, the widget is told', async () => {
    await mount();
    expect(sw('partner-b')?.getAttribute('aria-checked')).toBe('false');
    sw('partner-b')?.click();
    await until('on', () => sw('partner-b')?.getAttribute('aria-checked') === 'true');
    await until('logged', () => texts().includes('Partner B: social login (Journear Passport) turned on'));
    expect(changed).toEqual(['partner-b']);
    expect(logEntries().some(e => e.tone === 'warn')).toBe(false);
  });

  it('while a flip is in flight every switch waits, so a quick second flip cannot undo the first', async () => {
    await mount();
    let release = () => {};
    server.hold = new Promise<void>(r => (release = r));
    sw('partner-b')?.click();
    await until('both switches disabled', () => sw('partner-a')?.disabled === true && sw('partner-b')?.disabled === true);
    sw('partner-a')?.click(); // ignored: disabled
    sw('partner-b')?.click();
    expect(server.posts).toBe(1);
    server.hold = undefined;
    release();
    await until('enabled again', () => sw('partner-a')?.disabled === false && sw('partner-b')?.disabled === false);
    expect(server.posts).toBe(1);
    expect(sw('partner-a')?.getAttribute('aria-checked')).toBe('true');
    expect(sw('partner-b')?.getAttribute('aria-checked')).toBe('true');

    // Then a second flip, of the other partner, keeps the first.
    sw('partner-a')?.click();
    await until('A off', () => sw('partner-a')?.getAttribute('aria-checked') === 'false');
    expect(jar).toBe('demo_switches=partner-a:off.partner-b:on');
  });

  it('a refused flip says so in plain words, and changes nothing', async () => {
    await mount();
    server.refuseNext = 403;
    sw('partner-b')?.click();
    await until('logged', () => texts().length > 0);
    expect(texts()).toEqual(["Partner B: the switch didn't change. The portal said no (403)."]);
    expect(logEntries()[0]?.tone).toBe('warn');
    expect(sw('partner-b')?.getAttribute('aria-checked')).toBe('false');
    expect(changed).toEqual([]);
    await until('enabled again', () => sw('partner-b')?.disabled === false);
  });

  it('a flip that cannot reach the server says so', async () => {
    await mount();
    server.failNext = true;
    sw('partner-a')?.click();
    await until('logged', () => texts().length > 0);
    expect(texts()).toEqual(["Partner A: the switch didn't change. The portal didn't answer."]);
    expect(changed).toEqual([]);
    await until('enabled again', () => sw('partner-a')?.disabled === false);
  });

  it("a browser that doesn't keep the cookie: the log says the change wasn't kept, not that it was turned on", async () => {
    server.keepCookies = false;
    await mount();
    sw('partner-b')?.click();
    await until('logged', () => texts().length > 0);
    expect(texts()).toEqual([
      "Partner B: this browser didn't keep the change. Check that cookies are allowed for this page.",
    ]);
    expect(logEntries()[0]?.tone).toBe('warn');
    expect(sw('partner-b')?.getAttribute('aria-checked')).toBe('false');
    expect(changed).toEqual([]);
  });
});
