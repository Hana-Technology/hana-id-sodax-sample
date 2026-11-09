// The page's half of "your backend learns who the user is": send the identity token as a bearer token. The sample's
// backend (server/index.ts, `npm run server`) verifies it and answers with what it learned. Vite proxies /api to it.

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
