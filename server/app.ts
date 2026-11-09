// The sample backend's one route, as a plain request handler so tests can call it without a socket.
//
//   POST /api/session   Authorization: Bearer <Hana identity token>
//   → 200 { identity }                       the verified user (your app would start its own session here)
//   → 401 { error: 'expired' | 'invalid' }   the page calls getIdentityToken() again and retries once on 'expired'
//
// Never log the token itself (docs/integration.md section 15, rule 4).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { supportIdFromSub } from '@hana-id/core/support-id';
import { createHanaVerifier, HanaTokenError, type HanaVerifierConfig } from './verify.ts';

export function createApp(config: Partial<HanaVerifierConfig>) {
  const ready = Boolean(config.issuer && config.appId);
  const verifier = ready ? createHanaVerifier(config as HanaVerifierConfig) : null;

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(200, { ok: true, issuer: config.issuer ?? null, appIdSet: Boolean(config.appId), pins: config.pins?.length ?? 0 });
    }
    if (url.pathname !== '/api/session') return send(404, { error: 'not_found' });
    if (req.method !== 'POST') return send(405, { error: 'method_not_allowed' });
    if (!verifier) {
      return send(500, {
        error: 'server_not_configured',
        detail: 'Set HANA_APP_ID (and HANA_IDENTITY_ISSUER) in .env.local, then restart `npm run server`.',
      });
    }
    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token) return send(400, { error: 'missing_token' });

    try {
      // A sensitive action would pass { maxAgeSec } here and ask the page for a fresh token ({ maxAgeMs }).
      const identity = await verifier.verifyHanaIdentityToken(token);
      return send(200, {
        identity: {
          userId: identity.userId,
          supportId: supportIdFromSub(identity.userId),
          sessionId: identity.sessionId,
          email: identity.email,
          wallets: identity.wallets,
          loginMethods: identity.loginMethods,
          issuedAt: identity.issuedAt,
          pinned: (config.pins?.length ?? 0) > 0,
        },
      });
    } catch (e) {
      if (e instanceof HanaTokenError) return send(401, { error: e.code });
      return send(500, { error: 'internal' });
    }
  };
}
