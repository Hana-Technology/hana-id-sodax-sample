// Verifying a Hana identity token on your backend: the code of docs/integration.md section 15 ("Verify it (Node,
// jose)"), with one change: the issuer, app id and pins are passed in (createHanaVerifier) instead of read from
// process.env at import time, so the sample's tests can point it at a local issuer.
import {
  calculateJwkThumbprint,
  createRemoteJWKSet,
  errors,
  exportJWK,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

export interface HanaVerifierConfig {
  /** e.g. https://hana-id-api-sandbox-dev.tingtc.workers.dev/v1/identity (sandbox-dev). From your Hana app page. */
  issuer: string;
  /** Your app id (`app_…`), NOT your publishable key. The token's `aud`. */
  appId: string;
  /**
   * Recommended for anything of value: the key thumbprints Hana gives you (each is also its kid). A key that isn't one
   * of them is refused even if Hana's JWKS lists it. Empty: the JWKS URL alone is trusted.
   */
  pins: string[];
}

export interface HanaIdentity {
  userId: string; // sub: stable per user in your app
  sessionId: string; // sid: one per Hana session (device)
  wallets: { chain: 'stellar' | 'evm'; address: string }[];
  email: string | null; // only if the user agreed to share it with you
  loginMethods: string[];
  issuedAt: number; // seconds
}

export class HanaTokenError extends Error {
  constructor(readonly code: 'expired' | 'invalid' | 'stale') {
    super(code);
  }
}

export function createHanaVerifier(config: HanaVerifierConfig) {
  // Fail at startup, not open: jose skips the audience check entirely when `audience` is undefined, so a missing app id
  // would accept every app's tokens (the docs' `process.env.HANA_APP_ID!` hides exactly that).
  if (!config.issuer || !config.appId) throw new Error('createHanaVerifier: issuer and appId are required');
  // Caches the keys for 10 minutes and refetches on an unknown kid (at most every 30 s).
  const remoteKeys = createRemoteJWKSet(new URL(`${config.issuer}/jwks.json`));
  const hanaKeys: JWTVerifyGetKey = async (header, token) => {
    const key = await remoteKeys(header, token);
    // Judged by the key itself, never by its kid (anyone can put a pinned kid on another key).
    if (config.pins.length && !config.pins.includes(await calculateJwkThumbprint(await exportJWK(key)))) {
      throw new errors.JWKSNoMatchingKey();
    }
    return key;
  };

  async function verifyHanaIdentityToken(token: string, opts: { maxAgeSec?: number } = {}): Promise<HanaIdentity> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, hanaKeys, {
        issuer: config.issuer,
        audience: config.appId, // mandatory: a token for another app must fail
        algorithms: ['ES256'],
        typ: 'hana-identity+jwt',
        requiredClaims: ['sub', 'sid', 'iat', 'exp', 'wallets'],
        clockTolerance: 30,
        ...(opts.maxAgeSec ? { maxTokenAge: opts.maxAgeSec } : {}),
      }));
    } catch (e) {
      if (e instanceof errors.JWTExpired) throw new HanaTokenError(opts.maxAgeSec && e.claim === 'iat' ? 'stale' : 'expired');
      throw new HanaTokenError('invalid'); // fail closed
    }
    const wallets = Array.isArray(payload.wallets) ? (payload.wallets as HanaIdentity['wallets']) : [];
    return {
      userId: payload.sub!,
      sessionId: payload.sid as string,
      wallets,
      email: payload.email_verified === true && typeof payload.email === 'string' ? payload.email : null,
      loginMethods: Array.isArray(payload.login_methods) ? (payload.login_methods as string[]) : [],
      issuedAt: payload.iat!,
    };
  }

  return { verifyHanaIdentityToken };
}

// Bind the token to the request's wallet when the wallet also authenticated (e.g. a signed challenge):
export function assertWallet(identity: HanaIdentity, chain: 'stellar' | 'evm', address: string): void {
  const ok = identity.wallets.some(
    (w) => w.chain === chain && (chain === 'evm' ? w.address.toLowerCase() === address.toLowerCase() : w.address === address),
  );
  if (!ok) throw new HanaTokenError('invalid');
}
