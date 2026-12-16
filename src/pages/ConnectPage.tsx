import { useHana } from '@hana-id/react';
import type { HanaError } from '@hana-id/web';
import { ArrowClockwise, CheckCircle, Circle, CircleNotch, EnvelopeSimple, GoogleLogo, SignOut } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { loginOutcome } from '../hana/login';
import { useHanaEvent } from '../hana/useHanaEvent';
import { useProgress } from '../progress';
import { href } from '../route';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { useAction } from '../ui/useAction';

const LOGIN_CODE = `
import { HanaProvider, useHana } from '@hana-id/react';

// main.tsx: one provider for the whole app
<HanaProvider config={{
  publishableKey: import.meta.env.VITE_HANA_PUBLISHABLE_KEY,
  environment: 'sandbox-dev', // NEAR testnet
  evm: { chains: [{ id: 84532, rpcUrl: 'https://sepolia.base.org' }], defaultChainId: 84532 },
  stellar: { networkPassphrase: 'Test SDF Network ; September 2015' },
  announce: false, // our status chip says it
}}>

// In a component
const { status, walletLoading, login, client } = useHana();

// Call login() in the click itself, before any await,
// so the browser lets Journear open its window.
// A second click while a sign-in runs joins it (SDK 0.7.0).
<button onClick={() => login({ method: 'google' })}>
<button onClick={() => login({ method: 'email', emailHint })}>
// login() with no options: Journear shows its own chooser.

client.on('loginProgress', ({ stage }) => …);
// walletLoading: Journear's window has closed and the wallet
// loads (status is still 'logging_in'). Cancel still works.
client.cancelLogin(); // ends a pending sign-in`;

const SESSION_CODE = `
const { status, addresses, persistence, logout } = useHana();

// After a reload Journear restores the session by itself:
// status goes 'unlocking' → 'logged_in' with no popup.
client.expiresAtMs;   // when the session ends
client.on('sessionExpired', () => …); // sign in again

await logout(); // this app, this device, every tab`;

const STAGE_LABELS: Record<string, string> = {
  popup_connected: 'Journear window open',
  google: 'Signing in with Google',
  email_code: 'Email code sent',
  token: 'Checking your sign-in',
  linking: 'Joining your sign-in methods',
  chain: 'Preparing your wallet on NEAR testnet',
  // SDK 0.7.0, when Journear has instant sign-in on: Journear's own words for the wait.
  wallet_found: 'Loading your wallet',
  wallet_new: 'Creating your wallet',
  // SDK 0.8.0: the device asks for the passkey (passkeys are off until Journear switches them on).
  passkey: 'Use your passkey',
  key_pending: 'Google just rotated its signing key: finishing in a few seconds',
  done: 'Wallet ready',
};

export interface SignInStep {
  key: string;
  label: string;
  state: 'now' | 'done';
}

/** The sign-in stages so far, the last one in progress (before the first event: opening the window). */
export function signInSteps(stages: string[]): SignInStep[] {
  if (stages.length === 0) return [{ key: 'opening', label: 'Opening the Journear window', state: 'now' }];
  return stages.map((s, i) => ({ key: s, label: STAGE_LABELS[s] ?? s, state: i === stages.length - 1 ? 'now' : 'done' }));
}

function formatTime(ms: number | null | undefined): string {
  if (!ms) return 'unknown';
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** A rejected login(): a calm note when the user stopped it themselves, else the error notice (src/hana/login.ts). */
function LoginErrorNotice({ error }: { error: unknown }) {
  const outcome = loginOutcome(error, (ms) => formatTime(ms));
  if (outcome.kind === 'note')
    return (
      <Notice tone="info">
        <p>{outcome.text}</p>
      </Notice>
    );
  return (
    <>
      <ErrorNotice error={error} title="Sign-in didn’t finish." />
      {outcome.extra ? <p className="help">{outcome.extra}</p> : null}
    </>
  );
}

export function ConnectPage() {
  const { status, walletLoading, error, persistence, login, logout, client } = useHana();
  const { markDone } = useProgress();
  const signIn = useAction<unknown>();
  const signOut = useAction<void>();
  const [emailHint, setEmailHint] = useState('');
  const [stages, setStages] = useState<string[]>([]);

  useHanaEvent('loginProgress', ({ stage }) => setStages((s) => (s.includes(stage) ? s : [...s, stage])));
  useEffect(() => {
    if (status === 'logged_in') markDone('connect');
  }, [status, markDone]);

  const startLogin = (method: 'google' | 'email') => {
    if (!client) return;
    setStages([]);
    // Synchronous in the click: login() opens Hana's window before anything else.
    const hint = emailHint.trim();
    signIn.run(login(method === 'email' && hint ? { method, emailHint: hint } : { method }));
  };

  const vaultError = error && (error as HanaError).code === 'vault_unavailable' ? error : null;
  const loginError = signIn.state.status === 'error' ? signIn.state.error : null;

  return (
    <>
      <PageHead title="Connect a wallet">
        Your users sign in with Google or email in a Journear window and get a Stellar and an EVM wallet. No extension, no
        seed phrase, and the keys never touch this page.
      </PageHead>

      <Panel id="login" title="Sign in" code={LOGIN_CODE} codeTitle="Set up Journear and sign in">
        {status === 'unlocking' ? (
          <div aria-live="polite">
            <p>Starting Journear and checking for an existing session.</p>
            <span className="skeleton" style={{ width: '70%' }} />
            <span className="skeleton" style={{ width: '45%', marginTop: 10 }} />
          </div>
        ) : null}

        {vaultError ? (
          <div style={{ marginBottom: 18 }}>
            <ErrorNotice error={vaultError} title="Journear couldn’t start on this page." />
          </div>
        ) : null}

        {status === 'logged_out' || status === 'error' ? (
          <>
            {vaultError ? null : <p>Pick a sign-in method. Journear opens its own window, so keep pop-ups allowed for this site.</p>}
            <div className="field">
              <label htmlFor="email-hint">Email address (optional)</label>
              <input
                id="email-hint"
                className="input"
                type="email"
                autoComplete="email"
                placeholder="ada@example.com"
                value={emailHint}
                onChange={(e) => setEmailHint(e.target.value)}
              />
              <span className="help">Journear prefills it in its window. The 6-digit code is typed there, never on this page.</span>
            </div>
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={() => startLogin('google')} disabled={!client || !!vaultError}>
                <GoogleLogo size={18} weight="bold" aria-hidden />
                Continue with Google
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => startLogin('email')} disabled={!client || !!vaultError}>
                <EnvelopeSimple size={18} aria-hidden />
                Continue with email
              </button>
            </div>
            {loginError ? <LoginErrorNotice error={loginError} /> : null}
          </>
        ) : null}

        {status === 'logging_in' ? (
          <div aria-live="polite">
            {/* SDK 0.7.0: once the wallet loads, Journear's window has closed itself; Cancel still ends the sign-in. */}
            {walletLoading ? null : (
              <p>Finish signing in in the Journear window. The first sign-in takes a few seconds after you choose an account.</p>
            )}
            <ol className="progress">
              {signInSteps(stages).map((s) => (
                <li key={s.key} data-state={s.state}>
                  {s.state === 'now' ? <CircleNotch size={16} className="spin" aria-hidden /> : <CheckCircle size={16} aria-hidden />}
                  {s.label}
                </li>
              ))}
            </ol>
            <div className="actions" style={{ marginTop: 16 }}>
              <button type="button" className="btn btn-secondary" onClick={() => client?.cancelLogin()}>
                Cancel sign-in
              </button>
            </div>
          </div>
        ) : null}

        {status === 'logged_in' ? (
          <>
            <Notice tone="good">
              <p>
                <strong>You’re signed in.</strong> Your wallet is ready.
              </p>
            </Notice>
            <div className="actions" style={{ marginTop: 16 }}>
              <a className="btn btn-primary" href={href('wallet')}>
                See your wallet
              </a>
            </div>
          </>
        ) : null}
      </Panel>

      <Panel id="session" title="Your session" code={SESSION_CODE} codeTitle="Sessions and sign-out">
        {status === 'logged_in' ? (
          <>
            <dl className="kv">
              <dt>Status</dt>
              <dd>Signed in</dd>
              <dt>Ends</dt>
              <dd>{formatTime(client?.expiresAtMs)} at the latest, or after 2 hours idle</dd>
              <dt>Survives reload</dt>
              <dd>{persistence === 'none' ? 'No: this browser blocked storage, so each page load signs in again' : 'Yes'}</dd>
            </dl>
            <p style={{ margin: '16px 0', color: 'var(--ink-soft)' }}>
              Reload the page: Journear restores the wallet with one API call and no new sign-in.
            </p>
            <div className="actions">
              <button type="button" className="btn btn-secondary" onClick={() => location.reload()}>
                <ArrowClockwise size={18} aria-hidden />
                Reload to test
              </button>
              <button
                type="button"
                className="btn btn-quiet"
                disabled={signOut.running}
                onClick={() => signOut.run(logout())}
              >
                <SignOut size={18} aria-hidden />
                Log out
              </button>
            </div>
            {signOut.state.status === 'error' ? <ErrorNotice error={signOut.state.error} title="Logging out failed." /> : null}
          </>
        ) : (
          <p className="empty-inline" style={{ margin: 0, color: 'var(--muted)', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Circle size={16} aria-hidden />
            {status === 'unlocking'
              ? 'Checking for a saved session.'
              : vaultError
                ? 'No session: Journear isn’t available on this page.'
                : 'No session yet. Sign in above.'}
          </p>
        )}
        {signOut.state.status === 'done' && status === 'logged_out' ? (
          <Notice tone="info">
            <p>Logged out of this app on this device, in every tab.</p>
          </Notice>
        ) : null}
      </Panel>
    </>
  );
}
