// @vitest-environment node
// The stand-ins for Sodax's partner settings (server/stand-in.ts), which the local servers and the hosted copy share:
// the starting values, flipping, each visitor's own switches (a cookie), bad cookies, refused methods and cross-site
// writes, and the headers.
import { describe, expect, it } from 'vitest';
import {
  SECURITY_HEADERS,
  SWITCH_COOKIE,
  answerStandIn,
  cookieName,
  headersFile,
  parsePartners,
  partnerDefaults,
  readSwitches,
  type Partner,
} from '../server/stand-in.ts';

const ORIGIN = 'http://localhost:5173';
const DEFAULTS = partnerDefaults({ PARTNER_PUBLISHABLE_KEY: 'pk_test_fake' });

type Opts = { method?: string; cookie?: string; origin?: string | null; site?: string | null; base?: string };
function ask(path: string, { method = 'GET', cookie, origin, site, base = ORIGIN }: Opts = {}) {
  const headers = new Map<string, string>();
  if (cookie !== undefined) headers.set('cookie', cookie);
  // A browser sends Origin on a POST from the page (and Sec-Fetch-Site): same-origin unless a test says otherwise.
  const o = origin === undefined ? (method === 'POST' ? base : null) : origin;
  if (o !== null) headers.set('origin', o);
  const s = site === undefined ? (method === 'POST' ? 'same-origin' : null) : site;
  if (s !== null) headers.set('sec-fetch-site', s);
  const answer = answerStandIn({ method, url: new URL(path, base), headers: { get: n => headers.get(n) ?? null } }, DEFAULTS);
  return answer && { ...answer, json: JSON.parse(answer.body) as unknown };
}

/** A browser's cookie jar for this site: what the stand-in set last. */
class Visitor {
  cookie = '';
  ask(path: string, opts: Opts = {}) {
    const a = ask(path, { ...opts, cookie: this.cookie || undefined });
    const set = a?.headers['set-cookie'];
    if (set) this.cookie = set.split(';')[0] ?? '';
    return a;
  }
  flip(appId: string, on?: boolean) {
    return this.ask(`/__demo/switch?appId=${appId}${on === undefined ? '' : `&on=${on}`}`, { method: 'POST' });
  }
  switches() {
    return Object.fromEntries((this.ask('/__demo/partners')?.json as Partner[]).map(p => [p.appId, p.socialLogin]));
  }
  setting(appId: string) {
    return (this.ask(`/swaps/widget/config/${appId}`)?.json as { journear: { socialLogin: boolean } }).journear.socialLogin;
  }
}

describe('the starting values', () => {
  it('Partner A on and Partner B off, both with the key from .env.local', () => {
    const partners = ask('/__demo/partners')?.json as Partner[];
    expect(partners).toEqual([
      { appId: 'partner-a', name: 'Partner A', socialLogin: true, publishableKey: 'pk_test_fake' },
      { appId: 'partner-b', name: 'Partner B', socialLogin: false, publishableKey: 'pk_test_fake' },
    ]);
  });

  it('the configuration service answers in the shape the widget reads, after a short wait', () => {
    const a = ask('/swaps/widget/config/partner-b');
    expect(a?.status).toBe(200);
    expect(a?.wait).toBe(800);
    expect(a?.json).toEqual({
      appId: 'partner-b',
      feeBps: 10,
      feeReceiver: '0x0000000000000000000000000000000000000001',
      journear: { socialLogin: false, publishableKey: 'pk_test_fake' },
    });
    expect(ask('/swaps/widget/config/partner-a')?.json).toMatchObject({ journear: { socialLogin: true } });
  });

  it('.env.local can change them, and give Partner B its own key', () => {
    const d = partnerDefaults({
      PARTNER_PUBLISHABLE_KEY: 'pk_test_a',
      PARTNER_SOCIAL_LOGIN: 'off',
      PARTNER_B_SOCIAL_LOGIN: 'on',
      PARTNER_B_PUBLISHABLE_KEY: 'pk_test_b',
    });
    expect(d.map(p => [p.appId, p.socialLogin, p.publishableKey])).toEqual([
      ['partner-a', false, 'pk_test_a'],
      ['partner-b', true, 'pk_test_b'],
    ]);
    expect(partnerDefaults({}).map(p => p.publishableKey)).toEqual(['', '']);
  });

  it('unknown partners and addresses are not found', () => {
    expect(ask('/swaps/widget/config/partner-c')?.status).toBe(404);
    expect(ask('/swaps/widget/config/%E0%A4%A')?.status).toBe(404);
    expect(ask('/swaps/widget/config/partner-a/extra')?.status).toBe(404);
    expect(ask('/__demo/other')?.status).toBe(404);
    expect(ask('/__demo/switch?appId=partner-c', { method: 'POST' })?.status).toBe(404);
  });

  it('anything else is not a stand-in (the page and its files)', () => {
    for (const p of ['/', '/index.html', '/assets/index-abc.js', '/__demo', '/swapsx']) expect(ask(p)).toBeUndefined();
  });
});

describe('flipping a switch', () => {
  it('changes what the partner settings say for this visitor, and keeps it in a cookie', () => {
    const v = new Visitor();
    const a = v.flip('partner-b', true);
    expect(a?.status).toBe(200);
    expect(a?.json).toEqual({ appId: 'partner-b', name: 'Partner B', socialLogin: true, publishableKey: 'pk_test_fake' });
    expect(v.cookie).toBe(`${SWITCH_COOKIE}=partner-a:on.partner-b:on`);
    expect(v.switches()).toEqual({ 'partner-a': true, 'partner-b': true });
    expect(v.setting('partner-b')).toBe(true);

    v.flip('partner-a', false);
    expect(v.switches()).toEqual({ 'partner-a': false, 'partner-b': true });
    expect(v.setting('partner-a')).toBe(false);
  });

  it('without `on`, flips it; without `appId`, Partner A (as before)', () => {
    const v = new Visitor();
    v.flip('partner-b');
    expect(v.setting('partner-b')).toBe(true);
    v.flip('partner-b');
    expect(v.setting('partner-b')).toBe(false);
    v.ask('/__demo/switch', { method: 'POST' });
    expect(v.setting('partner-a')).toBe(false);
  });

  it('the cookie is for this server only, this site only, and lasts a week; on https, Secure and __Host-', () => {
    const http = ask('/__demo/switch?appId=partner-a&on=false', { method: 'POST' })?.headers['set-cookie'];
    expect(http).toBe(`${SWITCH_COOKIE}=partner-a:off.partner-b:off; Path=/; Max-Age=604800; HttpOnly; SameSite=Strict`);
    const base = 'https://demo.example';
    const https = ask('/__demo/switch?appId=partner-a&on=false', { method: 'POST', base })?.headers['set-cookie'];
    expect(https).toBe(
      `__Host-${SWITCH_COOKIE}=partner-a:off.partner-b:off; Path=/; Max-Age=604800; HttpOnly; SameSite=Strict; Secure`,
    );
    expect(cookieName(new URL(base))).toBe(`__Host-${SWITCH_COOKIE}`);
    expect(cookieName(new URL('http://localhost:5173'))).toBe(SWITCH_COOKIE);
  });

  it('on https only the __Host- cookie counts, and on http only the plain one', () => {
    const base = 'https://demo.example';
    const on = (cookie: string, b?: string) =>
      (ask('/swaps/widget/config/partner-b', { cookie, base: b })?.json as { journear: { socialLogin: boolean } }).journear
        .socialLogin;
    expect(on(`__Host-${SWITCH_COOKIE}=partner-b:on`, base)).toBe(true);
    expect(on(`${SWITCH_COOKIE}=partner-b:on`, base)).toBe(false);
    expect(on(`${SWITCH_COOKIE}=partner-b:on`)).toBe(true);
    expect(on(`__Host-${SWITCH_COOKIE}=partner-b:on`)).toBe(false);
  });

  it('an `on` other than true or false is refused and changes nothing', () => {
    const v = new Visitor();
    for (const on of ['yes', '1', '', 'TRUE']) {
      const a = v.ask(`/__demo/switch?appId=partner-b&on=${on}`, { method: 'POST' });
      expect(a?.status).toBe(400);
      expect(a?.headers['set-cookie']).toBeUndefined();
    }
    expect(v.switches()).toEqual({ 'partner-a': true, 'partner-b': false });
  });

  it('reading never sets the cookie', () => {
    for (const p of ['/__demo/partners', '/swaps/widget/config/partner-a']) expect(ask(p)?.headers['set-cookie']).toBeUndefined();
  });
});

describe('each visitor has their own switches', () => {
  it("one visitor's flips change nothing for another, or for a new visitor", () => {
    const alice = new Visitor();
    const bob = new Visitor();
    alice.flip('partner-a', false);
    alice.flip('partner-b', true);
    bob.flip('partner-b', true);
    bob.flip('partner-b', false);
    expect(alice.switches()).toEqual({ 'partner-a': false, 'partner-b': true });
    expect(bob.switches()).toEqual({ 'partner-a': true, 'partner-b': false });
    expect(new Visitor().switches()).toEqual({ 'partner-a': true, 'partner-b': false });
    expect(new Visitor().setting('partner-b')).toBe(false);
  });
});

describe('a cookie this server did not write is ignored', () => {
  const bad = [
    `${SWITCH_COOKIE}=`,
    `${SWITCH_COOKIE}=garbage`,
    `${SWITCH_COOKIE}=partner-b:yes`,
    `${SWITCH_COOKIE}=partner-b:ON`,
    `${SWITCH_COOKIE}=partner-c:on`,
    `${SWITCH_COOKIE}=partner-b:on.partner-b:on`,
    `${SWITCH_COOKIE}=partner-b:on.`,
    `${SWITCH_COOKIE}=partner-b:on.partner-a:off.x`,
    `${SWITCH_COOKIE}=partner-b:on;${SWITCH_COOKIE}=partner-a:off`,
    `${SWITCH_COOKIE}=partner-b:on${'.partner-a:on'.repeat(30)}`,
    `${SWITCH_COOKIE}="partner-b:on"`,
    `${SWITCH_COOKIE}=partner-b%3Aon`,
    `${SWITCH_COOKIE}=\u00a0partner-b:on`, // a no-break space before the value
    `x${SWITCH_COOKIE}=partner-b:on`,
  ];
  it.each(bad)('%s: Partner A on, Partner B off', cookie => {
    expect(readSwitches(cookie, DEFAULTS)).toBeUndefined();
    const partners = ask('/__demo/partners', { cookie })?.json as Partner[];
    expect(partners.map(p => p.socialLogin)).toEqual([true, false]);
    expect(ask('/swaps/widget/config/partner-b', { cookie })?.json).toMatchObject({ journear: { socialLogin: false } });
  });

  it('a Cookie header joined with ", " (not how browsers send it) gives the starting values', () => {
    // Browsers send one Cookie header, joined with "; ". Joined with ", " the value would read "partner-b:on, other=1",
    // which isn't one this server wrote, so it is ignored rather than guessed at.
    const cookie = `${SWITCH_COOKIE}=partner-b:on, other=1`;
    expect(readSwitches(cookie, DEFAULTS)).toBeUndefined();
    expect((ask('/__demo/partners', { cookie })?.json as Partner[]).map(p => p.socialLogin)).toEqual([true, false]);
  });

  it('other cookies around it are fine, and a partner it does not name keeps its starting value', () => {
    const cookie = `theme=dark; ${SWITCH_COOKIE}=partner-b:on; other=1`;
    expect((ask('/__demo/partners', { cookie })?.json as Partner[]).map(p => p.socialLogin)).toEqual([true, true]);
  });

  it('flipping with a bad cookie starts again from the starting values', () => {
    const a = ask('/__demo/switch?appId=partner-a&on=false', { method: 'POST', cookie: `${SWITCH_COOKIE}=partner-c:on` });
    expect(a?.headers['set-cookie']).toMatch(new RegExp(`^${SWITCH_COOKIE}=partner-a:off\\.partner-b:off;`));
  });
});

describe('refusals', () => {
  it('each address takes only the method it needs', () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']) {
      const a = ask('/__demo/partners', { method });
      expect(a?.status).toBe(405);
      expect(a?.headers.allow).toBe('GET');
      const c = ask('/swaps/widget/config/partner-a', { method });
      expect(c?.status).toBe(405);
      expect(c?.headers.allow).toBe('GET');
    }
    for (const method of ['GET', 'PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
      const a = ask('/__demo/switch?appId=partner-b&on=true', { method, origin: ORIGIN, site: 'same-origin' });
      expect(a?.status).toBe(405);
      expect(a?.headers.allow).toBe('POST');
      expect(a?.headers['set-cookie']).toBeUndefined();
    }
  });

  it('a switch flipped from another site, or without saying where from, is refused', () => {
    const cases: Opts[] = [
      { origin: 'https://evil.example', site: 'cross-site' },
      { origin: 'https://evil.example', site: null },
      { origin: 'http://localhost:5174', site: 'same-site' },
      { origin: ORIGIN, site: 'same-site' },
      { origin: ORIGIN, site: 'cross-site' },
      { origin: ORIGIN, site: 'none' },
      { origin: 'null', site: 'cross-site' },
      { origin: null, site: null },
      { origin: null, site: 'same-origin' },
      { origin: 'https://localhost:5173', site: 'same-origin' },
    ];
    for (const c of cases) {
      const a = ask('/__demo/switch?appId=partner-b&on=true', { method: 'POST', ...c });
      expect(a?.status, JSON.stringify(c)).toBe(403);
      expect(a?.headers['set-cookie']).toBeUndefined();
    }
    // The page itself (a browser that doesn't send Sec-Fetch-Site sends Origin): accepted.
    expect(ask('/__demo/switch?appId=partner-b&on=true', { method: 'POST', origin: ORIGIN, site: null })?.status).toBe(200);
  });
});

describe('headers', () => {
  it('every stand-in answer: JSON, never cached, nosniff, a referrer policy, not indexed', () => {
    const answers = [
      ask('/__demo/partners'),
      ask('/__demo/switch?appId=partner-b', { method: 'POST' }),
      ask('/swaps/widget/config/partner-a'),
      ask('/swaps/widget/config/nobody'),
      ask('/__demo/partners', { method: 'POST' }),
      ask('/__demo/switch', { method: 'POST', origin: 'https://evil.example' }),
    ];
    for (const a of answers) {
      expect(a?.headers['content-type']).toBe('application/json');
      expect(a?.headers['cache-control']).toBe('no-store');
      expect(a?.headers).toMatchObject(SECURITY_HEADERS);
    }
    expect(SECURITY_HEADERS).toEqual({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-robots-tag': 'noindex, nofollow',
    });
  });

  it('no opener policy and no Content Security Policy; other sites may frame the page for now', () => {
    const names = Object.keys(SECURITY_HEADERS);
    // An opener policy would cut the page off from Journear Passport's sign-in and approval windows.
    expect(names).not.toContain('cross-origin-opener-policy');
    expect(names).not.toContain('content-security-policy');
    // Framing by other sites stays allowed for now: a decision of 2026-12-02 (README, "Hosted copy"). Blocking it
    // would not affect Journear Passport's own hidden frame or its windows; change this test when that decision does.
    expect(names).not.toContain('x-frame-options');
  });

  it("the hosted copy's _headers file gives the page's files the same headers", () => {
    expect(headersFile()).toBe(
      '/*\n  x-content-type-options: nosniff\n  referrer-policy: strict-origin-when-cross-origin\n  x-robots-tag: noindex, nofollow\n',
    );
  });
});

describe('the build-time partner file', () => {
  it('reads back what the build writes', () => {
    expect(parsePartners(JSON.parse(JSON.stringify(DEFAULTS)))).toEqual(DEFAULTS);
  });
  it('refuses anything else', () => {
    const p = DEFAULTS[0] as Partner;
    for (const bad of [null, {}, [], [{ ...p, socialLogin: 'yes' }], [{ ...p, appId: 'A B' }], [p, p], [{ ...p, publishableKey: 1 }]])
      expect(() => parsePartners(bad)).toThrow(/npm run build/);
  });
  it('refuses a key that is not a test key, so the Worker fails as it starts', () => {
    const p = DEFAULTS[0] as Partner;
    for (const publishableKey of ['', 'pk_live_abc', 'pk_test_', 'pk_test_a b', 'sk_test_abc', ' pk_test_abc'])
      expect(() => parsePartners([{ ...p, publishableKey }]), publishableKey).toThrow(/pk_test_/);
    expect(parsePartners([{ ...p, publishableKey: 'pk_test_abc' }])[0]?.publishableKey).toBe('pk_test_abc');
  });
});
