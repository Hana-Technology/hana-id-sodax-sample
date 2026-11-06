import { useHana, useIdentityToken } from '@hana-id/react';
import { ArrowClockwise, CheckCircle, ShieldCheck } from '@phosphor-icons/react';
import { useEffect, useMemo } from 'react';
import { sendToBackend, type BackendResult } from '../identity/backend';
import { decodeForDisplay } from '../identity/jwt';
import { supportIdFromSub } from '../identity/support-id';
import { useProgress } from '../progress';
import { href } from '../route';
import { CopyButton } from '../ui/CopyButton';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';
import { useAction } from '../ui/useAction';

const PAGE_CODE = `
import { useIdentityToken } from '@hana-id/react';

// Silent: no popup. Minted on first use and kept fresh.
const { identityToken, refresh, error } = useIdentityToken();

// Send it to your backend as a bearer token.
await fetch('/api/session', {
  method: 'POST',
  headers: { authorization: \`Bearer \${identityToken}\` },
});

// Before a sensitive action, ask for a fresher one:
await refresh({ maxAgeMs: 60_000 });`;

const SERVER_CODE = `
// server/verify.ts (docs/integration.md section 15)
const { payload } = await jwtVerify(token, hanaKeys, {
  issuer: HANA_ISSUER,      // …/v1/identity
  audience: HANA_APP_ID,    // app_…, not the pk_ key
  algorithms: ['ES256'],
  typ: 'hana-identity+jwt',
  requiredClaims: ['sub', 'sid', 'iat', 'exp', 'wallets'],
  clockTolerance: 30,
});
// hanaKeys: Hana's JWKS ({iss}/jwks.json), and for anything
// of value only the key thumbprints you pinned.

payload.sub;      // your user id: key accounts on this
payload.wallets;  // [{ chain, address }], each proven`;

const CLAIM_NOTES: Record<string, string> = {
  iss: 'Hana’s issuer for this environment',
  aud: 'Your app id (app_…). Your backend must check it.',
  sub: 'The User ID: stable for this user in your app. Key your accounts on it.',
  sid: 'This Hana session (device). New at every sign-in.',
  iat: 'Issued at',
  exp: 'Expires at (at most 1 hour, never past the session)',
  jti: 'Random token id',
  wallets: 'Addresses whose keys this session proved it holds',
  login_methods: 'How the account signs in',
};

function renderClaim(key: string, value: unknown): string {
  if ((key === 'iat' || key === 'exp') && typeof value === 'number') {
    return `${value}  (${new Date(value * 1000).toLocaleString()})`;
  }
  if (Array.isArray(value) || (value && typeof value === 'object')) return JSON.stringify(value, null, 1);
  return String(value);
}

function backendMessage(r: Extract<BackendResult, { ok: false }>): string {
  switch (r.error) {
    case 'backend_unreachable':
      return 'The sample backend isn’t running. Start it in a second terminal with “npm run server”, then try again.';
    case 'server_not_configured':
      return r.detail ?? 'The backend needs HANA_APP_ID in .env.local.';
    case 'expired':
      return 'The token had expired. The page fetched a fresh one and retried once; try again.';
    case 'invalid':
      return 'The backend refused the token: wrong app id (aud), issuer or key. Check HANA_APP_ID and HANA_IDENTITY_PINS.';
    default:
      return `The backend answered ${r.status} (${r.error}).`;
  }
}

export function IdentityPage() {
  const { status, supportId } = useHana();
  const { identityToken, refresh, error } = useIdentityToken();
  const { markDone } = useProgress();
  const refreshAction = useAction<string | null>();
  const verify = useAction<BackendResult>();

  const decoded = useMemo(() => {
    if (!identityToken) return null;
    try {
      return decodeForDisplay(identityToken);
    } catch {
      return null;
    }
  }, [identityToken]);
  const sub = typeof decoded?.claims.sub === 'string' ? decoded.claims.sub : null;
  const computedSupportId = sub ? supportIdFromSub(sub) : null;

  useEffect(() => {
    if (identityToken) markDone('identity');
  }, [identityToken, markDone]);

  if (status !== 'logged_in') {
    return (
      <>
        <PageHead title="Tell your backend who the user is">A signed token your server verifies against Hana’s published keys.</PageHead>
        <SignInFirst what="get an identity token" />
      </>
    );
  }

  // On 'expired', get a fresh token and retry once (docs/integration.md section 15, rule 5).
  const verifyOnBackend = async (token: string): Promise<BackendResult> => {
    const first = await sendToBackend(token);
    if (first.ok || first.error !== 'expired') return first;
    const fresh = await refresh({ maxAgeMs: 30_000 });
    return fresh ? sendToBackend(fresh) : first;
  };

  return (
    <>
      <PageHead title="Tell your backend who the user is">
        The identity token is a short-lived signed JWT that says who the user is in your app, which wallets they hold and
        which session this is. Your server verifies it with Hana’s public keys, without calling Hana.
      </PageHead>

      <Panel id="token" title="Get a token" code={PAGE_CODE} codeTitle="In the page">
        {identityToken && decoded ? (
          <>
            <table className="claims">
              <caption className="visually-hidden">Identity token claims</caption>
              <tbody>
                {Object.entries(decoded.claims).map(([k, v]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td>
                      <span className={typeof v === 'string' && v.length > 20 ? 'mono' : undefined}>{renderClaim(k, v)}</span>
                      {CLAIM_NOTES[k] ? <span className="note">{CLAIM_NOTES[k]}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Notice tone="info">
              <p>
                Decoded in the browser for display only (header: <code>{String(decoded.header.alg)}</code>,{' '}
                <code>{String(decoded.header.typ)}</code>). Decoding proves nothing: only your backend’s verification does.
              </p>
            </Notice>
            {computedSupportId ? (
              <Notice tone={computedSupportId === supportId ? 'good' : 'info'}>
                <p>
                  Support ID computed from <code>sub</code>: <strong className="mono">{computedSupportId}</strong>
                  {supportId
                    ? computedSupportId === supportId
                      ? ', the same as useHana().supportId.'
                      : `, but useHana().supportId is ${supportId}.`
                    : '.'}
                </p>
              </Notice>
            ) : null}
            <div className="actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={refreshAction.running}
                onClick={() => refreshAction.run(refresh({ maxAgeMs: 30_000 }))}
              >
                <ArrowClockwise size={18} aria-hidden />
                Get a fresh token
              </button>
              <CopyButton value={identityToken} label="Copy token" />
            </div>
            {refreshAction.state.status === 'error' ? <ErrorNotice error={refreshAction.state.error} /> : null}
          </>
        ) : error ? (
          <>
            <ErrorNotice error={error} title="No identity token." />
            <div className="actions" style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-secondary" onClick={() => refreshAction.run(refresh())}>
                Try again
              </button>
            </div>
          </>
        ) : (
          <div aria-label="Fetching the identity token">
            <span className="skeleton" style={{ width: '80%' }} />
            <span className="skeleton" style={{ width: '65%', marginTop: 10 }} />
            <span className="skeleton" style={{ width: '72%', marginTop: 10 }} />
          </div>
        )}
      </Panel>

      <Panel id="verify" title="Verify it on your backend" code={SERVER_CODE} codeTitle="On your server">
        <p>
          The sample’s backend (<code>server/</code>, run with <code>npm run server</code>) checks the signature, issuer,
          audience and type, then answers with the user it found.
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!identityToken || verify.running}
            onClick={() => identityToken && verify.run(verifyOnBackend(identityToken))}
          >
            <ShieldCheck size={18} aria-hidden />
            {verify.running ? 'Verifying' : 'Send to backend'}
          </button>
        </div>
        {verify.state.status === 'done' && verify.state.value.ok ? (
          <div className="result" data-tone="good">
            <div className="result-title">
              <CheckCircle size={18} weight="fill" aria-hidden /> Verified by the backend
            </div>
            <dl className="kv">
              <dt>User ID</dt>
              <dd className="mono">{verify.state.value.identity.userId}</dd>
              <dt>Support ID</dt>
              <dd className="mono">{verify.state.value.identity.supportId ?? 'n/a'}</dd>
              <dt>Session</dt>
              <dd className="mono">{verify.state.value.identity.sessionId}</dd>
              <dt>Wallets</dt>
              <dd>
                {verify.state.value.identity.wallets.map((w) => (
                  <div key={w.chain} className="mono">
                    {w.chain}: {w.address}
                  </div>
                ))}
              </dd>
              <dt>Keys pinned</dt>
              <dd>{verify.state.value.identity.pinned ? 'Yes' : 'No (the JWKS URL alone is trusted)'}</dd>
            </dl>
          </div>
        ) : null}
        {verify.state.status === 'done' && !verify.state.value.ok ? (
          <Notice tone={verify.state.value.error === 'backend_unreachable' ? 'warn' : 'error'}>
            <p>{backendMessage(verify.state.value)}</p>
          </Notice>
        ) : null}
        {verify.state.status === 'error' ? <ErrorNotice error={verify.state.error} /> : null}
      </Panel>

      <div className="next">
        <a className="btn btn-primary" href={href('sodax')}>
          Next: Sodax swap
        </a>
      </div>
    </>
  );
}
