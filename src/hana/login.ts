// What the Connect page shows when hana.login() rejects (docs/integration.md sections 4 and 13). A sign-in the user
// stopped themselves isn't a failure: it gets a calm note, with no error box and no support details.
//
// - `login_cancelled`: the user closed Journear Passport's window (`data.reason: 'popup_closed'`), pressed Cancel
//   (`cancelLogin()`, no reason), or a newer sign-in with another method or email replaced it (SDK 0.7.0: a repeat
//   login() with the same options joins the running one instead); `link_remove`: the user chose, in Journear's window, to
//   remove this sign-in from the wallet it was linked to (the window finishes the removal; the next sign-in with it
//   opens a wallet of its own); `email_consent_declined` / `google_account_mismatch`: a new Google user didn't let Google
//   share the email address (or answered for another Google account) and then cancelled Journear's explanation.
// - `link_pending`: this sign-in waits to join a wallet (`data.effectiveAtMs`: from when). Journear's window says what
//   to do, and offers an email waiting to join a Google wallet "Cancel this link"; the page shows the SDK's sentence
//   and the date. (There is no `link_cancel` result: cancelling a link happens in Journear's window after this.)
// - Anything else: the usual error notice.
import { sdkSentence } from './errors';

export type LoginOutcome =
  /** A calm note: the user stopped the sign-in, nothing went wrong. */
  | { kind: 'note'; text: string }
  /** The usual error notice, with an optional extra line. */
  | { kind: 'error'; extra: string | null };

export const LOGIN_CLOSED_NOTE = 'You closed the Journear Passport window, so nothing changed. Sign in again when you’re ready.';
export const LOGIN_EMAIL_INSTEAD_NOTE =
  'Google didn’t share your email address, so nothing changed. Journear needs it to open a new wallet with Google. You can choose Continue with email instead.';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** The Journear code (a HanaError's own, or a provider error's `data.code`) and `data.reason` / `data`. */
function codeAndData(error: unknown): { code: string | null; data: Record<string, unknown> } {
  if (!isObj(error)) return { code: null, data: {} };
  const data = isObj(error.data) ? error.data : {};
  if (typeof data.code === 'string') return { code: data.code, data: isObj(data.data) ? data.data : {} };
  return { code: typeof error.code === 'string' ? error.code : null, data };
}

export function loginOutcome(error: unknown, formatDate: (ms: number) => string = (ms) => new Date(ms).toLocaleString()): LoginOutcome {
  const { code, data } = codeAndData(error);
  const reason = typeof data.reason === 'string' ? data.reason : null;
  if (code === 'login_cancelled') {
    if (reason === 'popup_closed') return { kind: 'note', text: LOGIN_CLOSED_NOTE };
    if (reason === 'email_consent_declined' || reason === 'google_account_mismatch') return { kind: 'note', text: LOGIN_EMAIL_INSTEAD_NOTE };
    // `link_remove` and a plain cancel: the SDK's own sentence says it.
    return { kind: 'note', text: sdkSentence(error) ?? 'The sign-in was cancelled. Nothing was changed.' };
  }
  if (code === 'link_pending') {
    const at = typeof data.effectiveAtMs === 'number' && Number.isFinite(data.effectiveAtMs) ? data.effectiveAtMs : null;
    return { kind: 'error', extra: at === null ? null : `It can open the wallet from ${formatDate(at)}.` };
  }
  return { kind: 'error', extra: null };
}
