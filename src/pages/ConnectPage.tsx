import { useHana } from '@hana-id/react';
import type { HanaError } from '@hana-id/web';
import { ArrowClockwise, CheckCircle, Circle, CircleNotch, SignOut } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { peekOf, WalletPeek } from '../balances/WalletPeek';
import { loginOutcome } from '../hana/login';
import { useHanaEvent } from '../hana/useHanaEvent';
import { useProgress } from '../progress';
import { href } from '../route';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { WalletComing } from '../ui/SignInFirst';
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
  unconfirmedAddresses: 'read-only', // show the wallet early
}}>

// In a component
const { status, walletLoading, login, client } = useHana();

// Call login() in the click itself, before any await,
// so the browser lets Journear open its window.
// A second click while a sign-in runs joins it (SDK 0.7.0).
<button onClick={() => login()}>Sign in</button>
// Your app's settings at Journear decide what the user sees.
// Email only: the window asks for the address straight away.
// login({ emailHint }) fills the address in for them.

client.on('loginProgress', ({ stage }) => …);
// walletLoading: Journear's window has closed. Show the user as
// signed in: what they approve now waits for the wallet itself.
client.cancelLogin(); // ends a pending sign-in

// A returning user's wallet, before the sign-in ends.
// For reading only: show the short form, with nothing to copy.
// Ask Journear to switch this on for your app.
const { unconfirmedAddresses } = useHana();
unconfirmedAddresses?.evm?.display;         // 0x3623…fE72
unconfirmedAddresses?.evm?.readOnlyAddress; // to read a balance`;

const SESSION_CODE = `
const { status, addresses, persistence, logout } = useHana();

// After a reload Journear restores the session by itself:
// status goes 'unlocking' → 'logged_in' with no popup.
client.expiresAtMs;   // when the session ends
client.on('sessionExpired', () => …); // sign in again

await logout(); // this app, this device, every tab`;

const STAGE_LABELS: Record<string, string> = {
  popup_connected: 'Journear window open',
  google: 'Signing in',
  email_code: 'Email code sent',
  token: 'Checking your sign-in',
  linking: 'Joining your sign-in methods',
  chain: 'Preparing your wallet on NEAR testnet',
  // SDK 0.7.0, when Journear has instant sign-in on: Journear's own words for the wait.
  wallet_found: 'Loading your wallet',
  wallet_new: 'Creating your wallet',
  // SDK 0.8.0: the device asks for the passkey (passkeys are off until Journear switches them on).
  passkey: 'Use your passkey',
  key_pending: 'Almost ready',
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

/** What `login()` gets: never a method (the app's settings decide), only the address the user typed, if any. */
export const loginOptions = (typed: string): { emailHint: string } | undefined => (typed.trim() ? { emailHint: typed.trim() } : undefined);

export function ConnectPage() {
  const { status, walletLoading, error, persistence, login, logout, client, addresses, unconfirmedAddresses } = useHana();
  const { markDone } = useProgress();
  const signIn = useAction<unknown>();
  const signOut = useAction<void>();
  const [emailHint, setEmailHint] = useState('');
  const [stages, setStages] = useState<string[]>([]);

  useHanaEvent('loginProgress', ({ stage }) => setStages((s) => (s.includes(stage) ? s : [...s, stage])));
  useEffect(() => {
    if (status === 'logged_in') markDone('connect');
  }, [status, markDone]);

  const startLogin = () => {
    if (!client) return;
    setStages([]);
    // Synchronous in the click: login() opens Hana's window before anything else.
    signIn.run(login(loginOptions(emailHint)));
  };

  const vaultError = error && (error as HanaError).code === 'vault_unavailable' ? error : null;
  // Journear's window has closed: the user is signed in as far as they can tell. The wallet follows in a few seconds,
  // and anything they approve before that waits for it by itself (SDK 0.7.0).
  const signedIn = status === 'logged_in' || walletLoading;
  const peek = peekOf(addresses, unconfirmedAddresses);
  const loginError = signIn.state.status === 'error' ? signIn.state.error : null;

  return (
    <>
      <PageHead title="Connect a wallet">
        Sign in and get a wallet. No extension, no seed phrase.
      </PageHead>

      <Panel id="login" title="Sign in" code={LOGIN_CODE} codeTitle="Set up Journear and sign in">
        {status === 'unlocking' ? (
          <div aria-live="polite">
            <p>Starting Journear.</p>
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
            </div>
            <div className="actions">
              <button type="button" className="btn btn-primary" onClick={startLogin} disabled={!client || !!vaultError}>
                Sign in
              </button>
            </div>
            {loginError ? <LoginErrorNotice error={loginError} /> : null}
          </>
        ) : null}

        {status === 'logging_in' && !walletLoading ? (
          <div aria-live="polite">
            <p>Finish signing in in the Journear window.</p>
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

        {signedIn ? (
          <>
            <Notice tone="good">
              <p>
                <strong>You’re signed in.</strong>
              </p>
            </Notice>
            <div className="actions" style={{ marginTop: 16 }}>
              <a className="btn btn-primary" href={href('wallet')}>
                See your wallet
              </a>
            </div>
          </>
        ) : null}

        {/* One place for both states, so the wallet shown early stays put when the sign-in ends. */}
        {peek ? (
          <WalletPeek peek={peek} />
        ) : walletLoading ? (
          <div style={{ marginTop: 20 }}>
            <WalletComing />
          </div>
        ) : null}
      </Panel>

      <Panel id="session" title="Your session" code={SESSION_CODE} codeTitle="Sessions and sign-out">
        {signedIn ? (
          <>
            <dl className="kv">
              <dt>Status</dt>
              <dd>Signed in</dd>
              {/* Known once the wallet is there. */}
              {status === 'logged_in' ? (
                <>
                  <dt>Ends</dt>
                  <dd>{formatTime(client?.expiresAtMs)} at the latest, or after 2 hours idle</dd>
                  <dt>Survives reload</dt>
                  <dd>{persistence === 'none' ? 'No: this browser blocked storage, so each page load signs in again' : 'Yes'}</dd>
                </>
              ) : null}
            </dl>
            <div className="actions" style={{ marginTop: 16 }}>
              {status === 'logged_in' ? (
                <button type="button" className="btn btn-secondary" onClick={() => location.reload()}>
                  <ArrowClockwise size={18} aria-hidden />
                  Reload to test
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-quiet"
                disabled={signOut.running}
                onClick={() => {
                  // Logging out while the wallet loads ends that sign-in too: one message, not two.
                  signIn.reset();
                  void signOut.run(logout()).catch(() => {});
                }}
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
