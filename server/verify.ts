// Verifying a Hana identity token on your backend: the code of docs/integration.md section 15 ("Verify it (Node,
// jose)"), with one change: the issuer, app id and pins are passed in (createHanaVerifier) instead of read from
// process.env at import time, so the sample's tests can point it at a local issuer. As in the guide, all three are
// required: without one of them nothing is verified (configProblem).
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
   * The key thumbprints from the guide's section 15, comma-separated (each is also its kid). A key that isn't one of
   * them is refused even if Hana's JWKS lists it. `jwks-only` trusts the JWKS URL alone (not for anything of value);
   * an empty value is refused, so a forgotten setting never drops the pins.
   */
  pins: string;
}

/** The app ID .env.example ships with. */
const PLACEHOLDER_APP_ID = 'app_replace_me';
const JWKS_ONLY = 'jwks-only';
const pinList = (pins: string): string[] => pins.split(',').map((s) => s.trim()).filter(Boolean);

/** What is wrong with the settings, in one line that says the fix; null when they are fine. */
export function configProblem(config: Partial<HanaVerifierConfig>): string | null {
  const appId = config.appId?.trim() ?? '';
  // jose skips the audience check when `audience` is undefined, so a missing app id would accept every app's tokens.
  if (!appId) return "HANA_APP_ID is not set: put your app ID (app_…, from Journear's email) in .env.local.";
  if (appId === PLACEHOLDER_APP_ID) return "HANA_APP_ID is still app_replace_me: put your app ID (app_…, from Journear's email) in .env.local, or run npm run setup.";
  if (!/^app_[A-Za-z0-9_-]{1,64}$/u.test(appId)) return "HANA_APP_ID isn't an app ID (app_…). Don't use the publishable key (pk_…).";
  const issuer = config.issuer && URL.canParse(config.issuer) ? new URL(config.issuer) : null;
  if (!issuer || (issuer.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(issuer.hostname))) return 'HANA_IDENTITY_ISSUER must be an https:// address.';
  const pins = config.pins?.trim() ?? '';
  if (!pins) return 'HANA_IDENTITY_PINS is not set: copy that line from .env.example into .env.local.';
  if (pins !== JWKS_ONLY && !(pinList(pins).length && pinList(pins).every((p) => /^[A-Za-z0-9_-]{43}$/u.test(p)))) {
    return "HANA_IDENTITY_PINS isn't a list of key thumbprints: copy that line from .env.example into .env.local.";
  }
  return null;
}

/** Whether only the pinned keys are accepted. */
export const isPinned = (config: Pick<HanaVerifierConfig, 'pins'>): boolean => config.pins.trim() !== JWKS_ONLY;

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
  // Fail at startup, not open.
  const problem = configProblem(config);
  if (problem) throw new Error(problem);
  const appId = config.appId.trim();
  const pins = isPinned(config) ? pinList(config.pins) : null;
  // Caches the keys for 10 minutes and refetches on an unknown kid (at most every 30 s).
  const remoteKeys = createRemoteJWKSet(new URL(`${config.issuer}/jwks.json`));
  const hanaKeys: JWTVerifyGetKey = async (header, token) => {
    const key = await remoteKeys(header, token);
    // Judged by the key itself, never by its kid (anyone can put a pinned kid on another key).
    if (pins && !pins.includes(await calculateJwkThumbprint(await exportJWK(key)))) {
      throw new errors.JWKSNoMatchingKey();
    }
    return key;
  };

  async function verifyHanaIdentityToken(token: string, opts: { maxAgeSec?: number } = {}): Promise<HanaIdentity> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, hanaKeys, {
        issuer: config.issuer,
        audience: appId, // mandatory: a token for another app must fail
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
