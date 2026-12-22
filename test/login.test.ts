import { HanaError, ProviderRpcError, userMessageFor } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { LOGIN_CLOSED_NOTE, loginOutcome } from '../src/hana/login';

describe('loginOutcome: what Connect shows when login() rejects', () => {
  it('a closed window is a calm note, not an error', () => {
    expect(loginOutcome(new HanaError('login_cancelled', 'x', { reason: 'popup_closed' }))).toEqual({ kind: 'note', text: LOGIN_CLOSED_NOTE });
  });

  it('a plain cancel (Cancel sign-in, a newer sign-in) is the SDK’s sentence, as a note', () => {
    expect(loginOutcome(new HanaError('login_cancelled', 'x'))).toEqual({ kind: 'note', text: 'The sign-in was cancelled. Nothing was changed.' });
  });

  it('link_remove: the user chose to remove this sign-in; the SDK’s sentence, as a note', () => {
    expect(loginOutcome(new HanaError('login_cancelled', 'x', { reason: 'link_remove' }))).toEqual({
      kind: 'note',
      text: 'You chose to remove this sign-in from that wallet. Finish it in the Journear Passport window. Then sign in again when you’re ready.',
    });
  });

  it('any other reason the user stopped it: the SDK’s sentence for that reason, as a note', () => {
    for (const reason of ['email_consent_declined', 'google_account_mismatch']) {
      const outcome = loginOutcome(new HanaError('login_cancelled', 'x', { reason }));
      expect(outcome).toEqual({ kind: 'note', text: userMessageFor('login_cancelled', { reason }) });
      expect(outcome).not.toEqual(loginOutcome(new HanaError('login_cancelled', 'x')));
    }
  });

  it('reads the Journear code in a provider error’s data too', () => {
    expect(loginOutcome(new ProviderRpcError(4001, 'x', { code: 'login_cancelled', data: { reason: 'popup_closed' } }))).toEqual({ kind: 'note', text: LOGIN_CLOSED_NOTE });
  });

  it('link_pending stays an error, with the date when Journear gives one', () => {
    expect(loginOutcome(new HanaError('link_pending', 'x', { effectiveAtMs: 1_800_000_000_000 }), () => 'the date')).toEqual({ kind: 'error', extra: 'It can open the wallet from the date.' });
    expect(loginOutcome(new HanaError('link_pending', 'x'))).toEqual({ kind: 'error', extra: null });
  });

  it('anything else is the usual error notice', () => {
    for (const e of [new HanaError('popup_blocked', 'x'), new HanaError('google_error', 'x'), new Error('boom'), undefined])
      expect(loginOutcome(e)).toEqual({ kind: 'error', extra: null });
  });
});
