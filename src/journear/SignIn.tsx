import type { ReactNode } from 'react';
import { BRAND } from './brand';
import { ChevronRightIcon, CheckCircleIcon, GoogleIcon, MailIcon } from './icons';
import { JournearMark } from './Mark';

// The sign-in entry in the Journear Passport style: the design system's login pattern (one primary provider, "or",
// the email option, and the footer badge "Secured by Journear Passport", the brand's one appearance in a host app),
// shown inline on the partner's Connect page. The partner's page around it keeps its own style.

/** The card every Journear sign-in view sits in, with the footer badge. Its own .jp-scope. */
export function SignInCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="jp-scope">
      <section className="jp-signin" aria-label={label}>
        {children}
        <SecuredBy />
      </section>
    </div>
  );
}

/** "Secured by Journear Passport", with the mark. */
export function SecuredBy() {
  return (
    <footer className="jp-secured">
      <JournearMark />
      <span>{BRAND.badge}</span>
    </footer>
  );
}

export interface SignInChooserProps {
  /** Shown above the providers: a line of advice, or Journear's notice when it can't start. */
  notice: ReactNode;
  emailHint: string;
  onEmailHintChange: (value: string) => void;
  onGoogle: () => void;
  onEmail: () => void;
  disabled: boolean;
  /** Why the last sign-in didn't finish, under the buttons. */
  error?: ReactNode;
}

/** Signed out: Google first (the one primary), then the email option with its optional address. */
export function SignInChooser(p: SignInChooserProps) {
  return (
    <SignInCard label={`Sign in with ${BRAND.product}`}>
      {p.notice}
      <button type="button" className="jp-provider primary" onClick={p.onGoogle} disabled={p.disabled}>
        <GoogleIcon />
        Continue with Google
        <span className="chev">
          <ChevronRightIcon />
        </span>
      </button>
      <div className="jp-or">or</div>
      <div className="jp-field">
        <label className="jp-label" htmlFor="email-hint">
          Email address <span className="opt">(optional)</span>
        </label>
        <div className="jp-iconfield">
          <span className="ic">
            <MailIcon />
          </span>
          <input
            id="email-hint"
            className="jp-input"
            type="email"
            autoComplete="email"
            placeholder="ada@example.com"
            aria-describedby="email-hint-help"
            value={p.emailHint}
            onChange={(e) => p.onEmailHintChange(e.target.value)}
          />
        </div>
        <span className="jp-hint" id="email-hint-help">
          {BRAND.company} fills it in for you in its window. You type the 6-digit code there, never on this page.
        </span>
      </div>
      <button type="button" className="jp-btn jp-btn-secondary jp-btn-lg jp-btn-block" onClick={p.onEmail} disabled={p.disabled}>
        Continue with email
      </button>
      {p.error}
    </SignInCard>
  );
}

export interface SignInStep {
  key: string;
  label: string;
  state: 'now' | 'done';
}

/** Signing in: what has happened so far in Journear's window, and a way out. */
export function SignInProgress({ steps, onCancel }: { steps: SignInStep[]; onCancel: () => void }) {
  return (
    <SignInCard label={`Signing in with ${BRAND.product}`}>
      <p className="sub">
        Finish signing in in the {BRAND.company} window. The first sign-in takes a few seconds after you choose an account.
      </p>
      <ol className="jp-progress" aria-live="polite">
        {steps.map((s) => (
          <li key={s.key} data-state={s.state}>
            {s.state === 'now' ? <span className="jp-spinner" aria-hidden /> : <CheckCircleIcon size={16} />}
            <span>{s.label}</span>
            {s.state === 'now' ? <span className="visually-hidden">(in progress)</span> : null}
          </li>
        ))}
      </ol>
      <button type="button" className="jp-btn jp-btn-secondary jp-btn-block" onClick={onCancel}>
        Cancel sign-in
      </button>
    </SignInCard>
  );
}
