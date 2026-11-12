import { supportIdFromSub } from '@hana-id/core/support-id';
import { useEmailSharing, useHana, useIdentityToken } from '@hana-id/react';
import { ArrowClockwise, CheckCircle, EnvelopeSimple, ShieldCheck } from '@phosphor-icons/react';
import { useEffect, useMemo } from 'react';
import { HAS_BACKEND, NO_BACKEND_NOTE, sendToBackend, type BackendResult } from '../identity/backend';
import { decodeForDisplay } from '../identity/jwt';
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
// hanaKeys: Journear's JWKS ({iss}/jwks.json), and for anything
// of value only the key thumbprints you pinned.

payload.sub;      // your user id: key accounts on this
payload.wallets;  // [{ chain, address }], each proven`;

const EMAIL_CODE = `
import { useEmailSharing, useIdentityToken } from '@hana-id/react';

const { request, state, error } = useEmailSharing();
const { refresh } = useIdentityToken();

// In the click, synchronously: it opens Journear's window, like login().
<button onClick={request}>Share my email</button>

// state: 'granted' | 'declined' | 'dismissed' (window closed)
// After 'granted' or 'declined', get a new token:
const token = await refresh();
// claims: email, email_verified (only once shared)

// Already shared? The same call shows Journear's "Stop sharing".`;

const CLAIM_NOTES: Record<string, string> = {
  iss: 'Journear’s issuer for this environment',
  aud: 'Your app id (app_…). Your backend must check it.',
  sub: 'The User ID: stable for this user in your app. Key your accounts on it.',
  sid: 'This Journear session (device). New at every sign-in.',
  iat: 'Issued at',
  exp: 'Expires at (at most 1 hour, never past the session)',
  jti: 'Random token id',
  wallets: 'Addresses whose keys this session proved it holds',
  login_methods: 'How the account signs in',
  email: 'Only for a user who shared it with your app. Key accounts on sub, not on this.',
  email_verified: 'True when email is present: Journear checked the address',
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

/**
 * The user's choice to share their verified email with this app, on Hana's sheet. `email` comes from the token's claim
 * (decoded for display). Always visible while signed in: the same call opens "Stop sharing" once shared, which the guide
 * requires apps with an auto-approve policy to offer, since their users may never see Hana's approval window.
 */
function EmailSharingPanel({ email, refresh }: { email: string | null; refresh: () => Promise<string | null> }) {
  const { request, state, error } = useEmailSharing();

  // A new answer changes what new tokens carry (emailSharingChanged, or the sheet's own answer): fetch one. "Dismissed"
  // changed nothing. A failure lands in useIdentityToken().error, shown above.
  useEffect(() => {
    if (state === 'granted' || state === 'declined') refresh().catch(() => undefined);
  }, [state, refresh]);

  return (
    <Panel id="email-sharing" title="Share the user’s email" code={EMAIL_CODE} codeTitle="useEmailSharing()">
      <p>
        Your backend sees a user’s email only if they share it with your app, on Journear’s own sheet (your app’s name and the
        exact address). Nothing is mandatory, and the user can stop at any time. The app’s email sharing setting has to be
        on in Journear’s partner portal (app page, Login &amp; sessions).
      </p>
      <dl className="kv" style={{ marginBottom: 14 }}>
        <dt>In this token</dt>
        <dd className={email ? 'mono' : undefined}>{email ?? 'No email: not shared yet'}</dd>
      </dl>
      <div className="actions">
        {/* request() in the click, synchronously: Hana's window opens here. */}
        <button type="button" className={`btn ${email ? 'btn-secondary' : 'btn-primary'}`} onClick={request}>
          <EnvelopeSimple size={18} aria-hidden />
          {email ? 'Manage email sharing' : 'Share my email'}
        </button>
        {email ? <span className="muted small">Journear’s window offers “Stop sharing”.</span> : null}
      </div>
      {state === 'granted' ? (
        <Notice tone="good">
          <p>
            <strong>Shared.</strong> New identity tokens carry <code>email</code> and <code>email_verified</code>.
          </p>
        </Notice>
      ) : null}
      {state === 'declined' ? (
        <Notice tone="info">
          <p>
            <strong>Not shared.</strong> New tokens have no <code>email</code> claim. A token issued before you stopped keeps
            it until it expires (at most 1 hour), and an address the backend stored is the backend’s to delete.
          </p>
        </Notice>
      ) : null}
      {state === 'dismissed' ? (
        <Notice tone="info">
          <p>The window was closed: nothing changed.</p>
        </Notice>
      ) : null}
      {error ? <ErrorNotice error={error} title="Couldn’t open email sharing." /> : null}
    </Panel>
  );
}

/**
 * "Verify it on your backend". With the sample backend (`npm run dev` + `npm run server`) the page sends it the token.
 * A build hosted as static files has nothing behind /api, so the step becomes a note and the server code stays.
 */
export function VerifyPanel({
  hasBackend,
  identityToken,
  refresh,
}: {
  hasBackend: boolean;
  identityToken: string | null;
  refresh: (options?: { maxAgeMs?: number }) => Promise<string | null>;
}) {
  const verify = useAction<BackendResult>();

  if (!hasBackend)
    return (
      <Panel id="verify" title="Verify it on your backend" code={SERVER_CODE} codeTitle="On your server">
        <p>
          Your server checks the token’s signature, issuer, audience and type before it trusts who the user is. The code
          on this panel is what the sample’s backend (<code>server/</code>) runs.
        </p>
        <Notice tone="info">
          <p>{NO_BACKEND_NOTE}</p>
        </Notice>
      </Panel>
    );

  // On 'expired', get a fresh token and retry once (docs/integration.md section 15, rule 5).
  const verifyOnBackend = async (token: string): Promise<BackendResult> => {
    const first = await sendToBackend(token);
    if (first.ok || first.error !== 'expired') return first;
    const fresh = await refresh({ maxAgeMs: 30_000 });
    return fresh ? sendToBackend(fresh) : first;
  };

  return (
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
            <dt>Email</dt>
            <dd className={verify.state.value.identity.email ? 'mono' : undefined}>{verify.state.value.identity.email ?? 'Not shared'}</dd>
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
      {verify.state.status === 'error' ? <ErrorNotice error={verify.state.error} action="identity_token" /> : null}
    </Panel>
  );
}

export function IdentityPage() {
  const { status, supportId } = useHana();
  const { identityToken, refresh, error } = useIdentityToken();
  const { markDone } = useProgress();
  const refreshAction = useAction<string | null>();

  const decoded = useMemo(() => {
    if (!identityToken) return null;
    try {
      return decodeForDisplay(identityToken);
    } catch {
      return null;
    }
  }, [identityToken]);
  const sub = typeof decoded?.claims.sub === 'string' ? decoded.claims.sub : null;
  const computedSupportId = useMemo(() => {
    try {
      return sub ? supportIdFromSub(sub) : null; // a TypeError for anything that isn't a sub
    } catch {
      return null;
    }
  }, [sub]);
  const email = decoded?.claims.email_verified === true && typeof decoded.claims.email === 'string' ? decoded.claims.email : null;

  useEffect(() => {
    if (identityToken) markDone('identity');
  }, [identityToken, markDone]);

  if (status !== 'logged_in') {
    return (
      <>
        <PageHead title="Tell your backend who the user is">A signed token your server verifies against Journear’s published keys.</PageHead>
        <SignInFirst what="get an identity token" />
      </>
    );
  }

  return (
    <>
      <PageHead title="Tell your backend who the user is">
        The identity token is a short-lived signed JWT that says who the user is in your app, which wallets they hold and
        which session this is. Your server verifies it with Journear’s public keys, without calling Journear.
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
            {refreshAction.state.status === 'error' ? <ErrorNotice error={refreshAction.state.error} action="identity_token" /> : null}
          </>
        ) : error ? (
          <>
            <ErrorNotice error={error} action="identity_token" title="No identity token." />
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

      <EmailSharingPanel email={email} refresh={refresh} />

      <VerifyPanel hasBackend={HAS_BACKEND} identityToken={identityToken} refresh={refresh} />

      <div className="next">
        <a className="btn btn-primary" href={href('sodax')}>
          Next: Sodax swap
        </a>
      </div>
    </>
  );
}
