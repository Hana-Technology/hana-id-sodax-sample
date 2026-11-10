// The page's half of "your backend learns who the user is": send the identity token as a bearer token. The sample's
// backend (server/index.ts, `npm run server`) verifies it and answers with what it learned. Vite proxies /api to it.

/**
 * Whether this build has the sample backend behind /api. `VITE_HAS_BACKEND` decides (`true`/`1`/`on`/`yes` or
 * `false`/`0`/`off`/`no`); unset, it is on under `npm run dev` and off in a production build, which is usually hosted
 * as static files with nothing behind /api.
 */
export function hasBackend(env: { DEV?: boolean; VITE_HAS_BACKEND?: string }): boolean {
  const v = (env.VITE_HAS_BACKEND ?? '').trim().toLowerCase();
  if (['true', '1', 'on', 'yes'].includes(v)) return true;
  if (['false', '0', 'off', 'no'].includes(v)) return false;
  return env.DEV === true;
}

export const HAS_BACKEND = hasBackend(import.meta.env);

/** What the Identity token page says instead of "Send to backend" on a build without one. */
export const NO_BACKEND_NOTE =
  'This hosted demo has no backend, so there is nothing here to send the token to. The README shows how to verify it on a server: run the sample locally with “npm run server”, or use the code on this page in your own backend.';

export interface VerifiedIdentity {
  userId: string;
  supportId: string | null;
  sessionId: string;
  /** Only when the user shared it with this app; key accounts on `userId`, not on this. */
  email: string | null;
  wallets: { chain: 'stellar' | 'evm'; address: string }[];
  loginMethods: string[];
  issuedAt: number;
  pinned: boolean;
}

export type BackendResult =
  | { ok: true; identity: VerifiedIdentity }
  | { ok: false; status: number; error: string; detail?: string };

export async function sendToBackend(token: string, fetchImpl: typeof fetch = fetch): Promise<BackendResult> {
  let res: Response;
  try {
    res = await fetchImpl('/api/session', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  } catch {
    return { ok: false, status: 0, error: 'backend_unreachable' };
  }
  const body = (await res.json().catch(() => null)) as
    | { identity?: VerifiedIdentity; error?: string; detail?: string }
    | null;
  if (res.ok && body?.identity) return { ok: true, identity: body.identity };
  // Vite answers 502/504 (or HTML) when nothing listens behind the proxy.
  if (!body) return { ok: false, status: res.status, error: 'backend_unreachable' };
  return { ok: false, status: res.status, error: body.error ?? 'unknown', ...(body.detail ? { detail: body.detail } : {}) };
}
