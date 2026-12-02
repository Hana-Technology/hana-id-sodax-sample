// The stand-ins for Sodax's partner settings, shared by the local server (vite.config.ts, through ./node.ts) and the
// hosted copy (./worker.ts), so the two can't drift. No Node or Cloudflare API here: only URL and plain objects.
//
// - `GET /swaps/widget/config/{appId}` stands in for Sodax's partner configuration service, with two more fields per
//   partner: `journear: { socialLogin, publishableKey }`. It answers after a short wait (`wait`), as a real fetch does
//   after the widget has mounted.
// - `GET /__demo/partners` (every partner and its setting) and `POST /__demo/switch?appId=…&on=true|false` (sets one
//   partner's switch; without `on`, flips it) stand in for Sodax's portal.
//
// The switches are kept per visitor, in a cookie this server reads and writes (the page never reads it), so one
// visitor flipping a switch on a hosted copy changes nothing for anyone else, and the settings still come from "Sodax's
// server". With no cookie, or a cookie that isn't exactly what this server writes, the starting values apply: Partner A
// on, Partner B off (or what .env.local said at build time).

export type Partner = { appId: string; name: string; socialLogin: boolean; publishableKey: string };

/** Partner A and Partner B as they start, from .env.local's values (see .env.example). */
export function partnerDefaults(env: Record<string, string | undefined>): Partner[] {
  const key = env.PARTNER_PUBLISHABLE_KEY ?? '';
  return [
    { appId: 'partner-a', name: 'Partner A', socialLogin: (env.PARTNER_SOCIAL_LOGIN ?? 'on') !== 'off', publishableKey: key },
    {
      appId: 'partner-b',
      name: 'Partner B',
      socialLogin: (env.PARTNER_B_SOCIAL_LOGIN ?? 'off') === 'on',
      publishableKey: env.PARTNER_B_PUBLISHABLE_KEY || key,
    },
  ];
}

/** Checks a list of partners read from a file (the hosted copy's build output); throws if it isn't one. */
export function parsePartners(value: unknown): Partner[] {
  const ok =
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      p =>
        typeof p === 'object' &&
        p !== null &&
        typeof p.appId === 'string' &&
        /^[a-z0-9-]{1,40}$/.test(p.appId) &&
        typeof p.name === 'string' &&
        typeof p.socialLogin === 'boolean' &&
        typeof p.publishableKey === 'string',
    ) &&
    new Set(value.map((p: Partner) => p.appId)).size === value.length;
  if (!ok) throw new Error('The partner settings file is not a list of partners: run `npm run build` again.');
  return (value as Partner[]).map(({ appId, name, socialLogin, publishableKey }) => ({ appId, name, socialLogin, publishableKey }));
}

/** The cookie that keeps one visitor's switches. Its value: `partner-a:on.partner-b:off`. */
export const SWITCH_COOKIE = 'demo_switches';
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60; // a week
const COOKIE_MAX_LENGTH = 200;

/** How long the configuration service takes to answer, as a real one does after the widget has mounted. */
export const CONFIG_WAIT_MS = 800;

/** Headers on every answer, the stand-ins' and the page's files' alike (local servers and the hosted copy). No
 * Content Security Policy and no Cross-Origin-Opener-Policy: Journear Passport's hidden frame and its sign-in and
 * approval windows must keep working (README, "What Journear Passport's SDK needs from the page"). */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-robots-tag': 'noindex, nofollow',
};

/** What a stand-in needs from a request. `url` is the full address the browser used (it gives this site's origin). */
export type StandInRequest = { method: string; url: URL; headers: { get(name: string): string | null } };
/** A stand-in's answer. `wait`: milliseconds to wait before sending it. */
export type StandInAnswer = { status: number; headers: Record<string, string>; body: string; wait?: number };

/** The visitor's switches from the request's cookie, or undefined when there is none or it isn't one this server
 * wrote (an unknown partner, a value other than on/off, a partner twice, extra text, two such cookies…). */
export function readSwitches(cookieHeader: string | null, partners: readonly Partner[]): Map<string, boolean> | undefined {
  if (!cookieHeader) return undefined;
  const values = cookieHeader
    .split(';')
    .map(c => c.trim())
    .filter(c => c.startsWith(`${SWITCH_COOKIE}=`))
    .map(c => c.slice(SWITCH_COOKIE.length + 1));
  if (values.length !== 1) return undefined;
  const value = values[0] ?? '';
  if (value.length === 0 || value.length > COOKIE_MAX_LENGTH) return undefined;
  const known = new Set(partners.map(p => p.appId));
  const switches = new Map<string, boolean>();
  for (const part of value.split('.')) {
    const m = /^([a-z0-9-]+):(on|off)$/.exec(part);
    if (!m?.[1] || !known.has(m[1]) || switches.has(m[1])) return undefined;
    switches.set(m[1], m[2] === 'on');
  }
  return switches;
}

/** Every partner with this visitor's switches applied (a partner the cookie doesn't name keeps its starting value). */
export function currentPartners(cookieHeader: string | null, defaults: readonly Partner[]): Partner[] {
  const switches = readSwitches(cookieHeader, defaults);
  return defaults.map(p => ({ ...p, socialLogin: switches?.get(p.appId) ?? p.socialLogin }));
}

function switchCookie(partners: readonly Partner[], secure: boolean): string {
  const value = partners.map(p => `${p.appId}:${p.socialLogin ? 'on' : 'off'}`).join('.');
  // HttpOnly: only this server reads it. SameSite=Strict: another site's page can't send it here.
  return `${SWITCH_COOKIE}=${value}; Path=/; Max-Age=${COOKIE_MAX_AGE}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}): StandInAnswer => ({
  status,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY_HEADERS, ...extra },
  body: JSON.stringify(body),
});

const refuseMethod = (allow: string) => json(405, { error: 'method not allowed' }, { allow });

/** A write must come from a page of this site: the browser says where the request comes from (`Origin`, and
 * `Sec-Fetch-Site` where it sends it). A request that doesn't say is refused too. */
function fromThisSite(req: StandInRequest): boolean {
  const origin = req.headers.get('origin');
  const site = req.headers.get('sec-fetch-site');
  return origin === req.url.origin && (site === null || site === 'same-origin');
}

/**
 * Answers a stand-in's request: anything under `/__demo/` or `/swaps/` (404 for an address it doesn't know, 405 for
 * another method). Returns undefined for every other address (the page's own files).
 */
export function answerStandIn(req: StandInRequest, defaults: readonly Partner[]): StandInAnswer | undefined {
  const path = req.url.pathname;
  if (!path.startsWith('/__demo/') && !path.startsWith('/swaps/')) return undefined;
  const cookie = req.headers.get('cookie');

  if (path === '/__demo/partners') {
    if (req.method !== 'GET') return refuseMethod('GET');
    return json(200, currentPartners(cookie, defaults));
  }

  if (path === '/__demo/switch') {
    if (req.method !== 'POST') return refuseMethod('POST');
    if (!fromThisSite(req)) return json(403, { error: 'only this site can change the switches' });
    const partners = currentPartners(cookie, defaults);
    const p = partners.find(x => x.appId === (req.url.searchParams.get('appId') ?? 'partner-a'));
    if (!p) return json(404, { error: 'unknown partner' });
    const on = req.url.searchParams.get('on');
    if (on !== null && on !== 'true' && on !== 'false') return json(400, { error: 'on must be true or false' });
    p.socialLogin = on === null ? !p.socialLogin : on === 'true';
    return json(200, p, { 'set-cookie': switchCookie(partners, req.url.protocol === 'https:') });
  }

  const m = /^\/swaps\/widget\/config\/([^/]+)$/.exec(path);
  if (!m?.[1]) return json(404, { error: 'not found' });
  if (req.method !== 'GET') return refuseMethod('GET');
  let appId: string;
  try {
    appId = decodeURIComponent(m[1]);
  } catch {
    return json(404, { error: 'unknown partner' });
  }
  const p = currentPartners(cookie, defaults).find(x => x.appId === appId);
  if (!p) return { ...json(404, { error: 'unknown partner' }), wait: CONFIG_WAIT_MS };
  return {
    ...json(200, {
      appId: p.appId,
      feeBps: 10,
      feeReceiver: '0x0000000000000000000000000000000000000001',
      journear: { socialLogin: p.socialLogin, publishableKey: p.publishableKey },
    }),
    wait: CONFIG_WAIT_MS,
  };
}
