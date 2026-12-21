import { HanaError, HanaSponsorError, ProviderRpcError, USER_REJECTED_REASONS, userMessageFor } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BUSY_MESSAGE,
  describeError,
  isBusy,
  isMainnetRefusal,
  limitText,
  MAINNET_REFUSAL_REASONS,
  retryAfterMs,
  sdkSentence,
  supportLine,
  usdNumber,
  USER_REJECTED_HINTS,
  USER_REJECTED_UNKNOWN_HINT,
  USER_REJECTED_UNKNOWN_WORDING_NEEDED,
  usdText,
  waitText,
} from '../src/hana/errors';
import { SODAX_UNAVAILABLE_CODE } from '../src/sodax/cooldown';
import { BusyNotice, ErrorNoticeView } from '../src/ui/Notice';

describe('describeError', () => {
  it('reads a HanaError with its API request ID (D405)', () => {
    const info = describeError(new HanaError('rate_limited', 'slow down', { requestId: '8d1f2c3a4b5e6f70-SIN' }));
    expect(info).toMatchObject({ code: 'rate_limited', requestId: '8d1f2c3a4b5e6f70-SIN', reason: null, rpcCode: null });
    expect(info.hint).toMatch(/Wait a minute/);
  });

  it('reads an EIP-1193 error: numeric code, Journear code and reason in data', () => {
    const info = describeError(new ProviderRpcError(4100, 'no', { code: 4100, reason: 'mainnet_not_allowed' }));
    expect(info.code).toBe('4100');
    expect(info.reason).toBe('mainnet_not_allowed');
    expect(info.hint).toMatch(/test networks only/);
  });

  it('explains a cap refusal with Journear’s value and the cap', () => {
    const info = describeError(new ProviderRpcError(4100, 'over', { code: 4100, reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' }));
    expect(info).toMatchObject({ code: '4100', reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' });
    expect(info.hint).toBe(
      'Journear values this request at $12.40, over its mainnet demo limit of $9.99 per transaction (fee included). Nothing was signed: try a smaller amount.',
    );
    expect(supportLine(info, null, new Date('2026-11-06T00:00:00Z'))).toBe(
      'code=4100 reason=mainnet_demo_over_cap usd=$12.40 capUsd=$9.99 at=2026-11-06T00:00:00.000Z origin=n/a',
    );
  });

  it('explains a cap refusal without its numbers too', () => {
    const info = describeError(new HanaError(4100, 'over', { reason: 'mainnet_demo_over_cap' }));
    expect(info.usd).toBeNull();
    expect(info.hint).toMatch(/limit per transaction/);
  });

  it('has a plain message for every mainnet refusal reason', () => {
    for (const reason of MAINNET_REFUSAL_REASONS) {
      const e = new ProviderRpcError(4100, 'refused', { code: 4100, reason });
      expect(isMainnetRefusal(e)).toBe(true);
      expect(describeError(e).hint).not.toMatch(/Something went wrong|Check that you are signed in/);
    }
    expect([...MAINNET_REFUSAL_REASONS].sort()).toEqual([
      'mainnet_demo_over_cap',
      'mainnet_demo_prices_stale',
      'mainnet_demo_unconfirmed',
      'mainnet_demo_unknown_call',
      'mainnet_demo_unpriced',
      'mainnet_demo_wrong_destination',
      'mainnet_not_allowed',
    ]);
    expect(isMainnetRefusal(new ProviderRpcError(4100, 'no', { code: 4100, reason: 'invalid_request' }))).toBe(false);
    expect(isMainnetRefusal(new Error('boom'))).toBe(false);
  });

  it('reads mainnet_demo_unconfirmed, which comes as api_unavailable', () => {
    const info = describeError(new HanaError('api_unavailable', 'x', { reason: 'mainnet_demo_unconfirmed' }));
    expect(info.code).toBe('api_unavailable');
    expect(info.hint).toMatch(/try again in a few seconds/);
  });

  it('keeps the numeric code when the provider maps a string code', () => {
    const info = describeError(new ProviderRpcError(4001, 'closed', { code: 'login_cancelled' }));
    expect(info).toMatchObject({ code: 'login_cancelled', rpcCode: 4001 });
  });

  it('explains vault_unavailable by its reason', () => {
    const info = describeError(new HanaError('vault_unavailable', 'x', { reason: 'no_answer', attempts: 2 }));
    expect(info.hint).toMatch(/origin/);
  });

  it('handles anything thrown', () => {
    expect(describeError(new Error('boom'))).toMatchObject({ code: 'unknown', message: 'boom' });
    expect(describeError(undefined).code).toBe('unknown');
  });

  it('builds a support line with the Support ID and no secrets', () => {
    const info = describeError(new HanaError('api_unavailable', 'down', { requestId: 'abc-123' }));
    const line = supportLine(info, 'HANA-ABCD-EFGH', new Date('2026-11-06T00:00:00Z'));
    expect(line).toBe('code=api_unavailable requestId=abc-123 supportId=HANA-ABCD-EFGH at=2026-11-06T00:00:00.000Z origin=n/a');
  });
});

describe('usdText and usdNumber', () => {
  it('reads the documented "$12.40" strings of a cap refusal, and nothing else', () => {
    expect(usdText('$12.40')).toBe('$12.40');
    expect(usdText('$123.00')).toBe('$123.00');
    expect(usdText('12.40')).toBeNull();
    expect(usdText(12.4)).toBeNull();
    expect(usdText('about $5')).toBeNull();
    expect(usdText(undefined)).toBeNull();
    expect(usdNumber('$12.40')).toBe(12.4);
    expect(usdNumber(null)).toBeNull();
  });
});

describe('email sharing errors', () => {
  it('says email sharing is off for the app in the SDK’s words', () => {
    expect(describeError(new HanaError('email_sharing_unavailable', 'x', { reason: 'off' })).hint).toBe('This app doesn’t ask for your email address. Nothing was shared.');
  });
  it('asks the user to sign in again when Journear has no address', () => {
    expect(describeError(new HanaError('email_sharing_unavailable', 'x', { reason: 'no_address' })).hint).toMatch(/Sign in again/);
  });
  it('explains busy with the SDK’s sentence', () => {
    expect(describeError(new HanaError('busy', 'x')).hint).toBe(new HanaError('busy', 'x').userMessage);
    expect(describeError(new HanaError('busy', 'x')).hint).toMatch(/finishing something else/);
  });
});

describe('the "busy" state: limits, quotas and outages', () => {
  it('has one message', () => {
    expect(BUSY_MESSAGE).toBe('The demo is busy right now. Please try again in a few minutes.');
  });

  it.each([
    ['Journear rate_limited', new HanaError('rate_limited', 'slow down', { requestId: 'r-1' })],
    ['Journear rate_limited with a reason', new HanaError('rate_limited', 'x', { reason: 'any_reason' })],
    ['Journear api_unavailable', new HanaError('api_unavailable', 'down')],
    ['Journear api_unavailable: email service', new HanaError('api_unavailable', 'x', { reason: 'email_match_unavailable' })],
    ['Journear api_unavailable: NEAR providers', new HanaError('api_unavailable', 'x', { reason: 'path_unconfirmed' })],
    ['Journear identity_unavailable', new HanaError('identity_unavailable', 'x')],
    ['the provider wrapping rate_limited', new ProviderRpcError(4100, 'no', { code: 'rate_limited' })],
    ['HTTP 429 on the error', Object.assign(new Error('nope'), { status: 429 })],
    ['HTTP 503 on the error', Object.assign(new Error('nope'), { status: 503 })],
    ['HTTP 429 in data', Object.assign(new Error('nope'), { data: { status: 429 } })],
    ['HTTP 503 on a response', Object.assign(new Error('nope'), { response: { status: 503 } })],
    ['HTTP 429 on a cause (viem)', new Error('HTTP request failed.', { cause: Object.assign(new Error('x'), { status: 429 }) })],
    ['the Sodax pause', { ok: false, code: SODAX_UNAVAILABLE_CODE, message: 'Sodax isn’t answering right now' }],
    ['a Sodax failure with code 429', { ok: false, code: '429', message: 'temporarily_blocked' }],
    ['a Sodax failure with code 503', { ok: false, code: '503', message: 'x' }],
    ['a message: Horizon', 'Horizon answered 429'],
    ['a message: viem', 'HTTP request failed. Status: 503'],
    ['a message: too many requests', new Error('Too Many Requests')],
    ['a message: rate limit', 'over rate limit'],
    ['a message: quota', 'Daily quota exceeded'],
    ['a message: service unavailable', 'Service Unavailable'],
  ])('%s: busy', (_name, e) => {
    expect(isBusy(e)).toBe(true);
  });

  it.each([
    ['the mainnet demo check (its own "a few seconds" message)', new HanaError('api_unavailable', 'x', { reason: 'mainnet_demo_unconfirmed' })],
    ['api_unavailable: disputed path', new HanaError('api_unavailable', 'x', { reason: 'path_disputed' })],
    ['api_unavailable: consent not recorded', new HanaError('api_unavailable', 'x', { reason: 'consent_not_recorded' })],
    ['identity_unavailable: this browser', new HanaError('identity_unavailable', 'x', { reason: 'no_share' })],
    ['Journear busy with a sign-in', new HanaError('busy', 'x')],
    ['the user closing the window', new ProviderRpcError(4001, 'closed', { code: 4001 })],
    ['a mainnet refusal', new ProviderRpcError(4100, 'over', { code: 4100, reason: 'mainnet_demo_over_cap' })],
    ['vault_unavailable', new HanaError('vault_unavailable', 'x', { reason: 'no_answer' })],
    ['email sharing off', new HanaError('email_sharing_unavailable', 'x', { reason: 'off' })],
    ['session_ended', new HanaError('session_ended', 'x')],
    ['HTTP 500', Object.assign(new Error('nope'), { status: 500 })],
    ['HTTP 404', Object.assign(new Error('nope'), { status: 404 })],
    ['the solver’s refusal', { ok: false, code: '-23', message: 'Input amount too low' }],
    ['a network failure', new Error('Failed to fetch')],
    ['an amount that happens to be 429', 'Input amount 429 too low'],
    ['Horizon 500', 'Horizon answered 500'],
    ['anything else', new Error('boom')],
    ['nothing', undefined],
  ])('%s: not busy', (_name, e) => {
    expect(isBusy(e)).toBe(false);
  });

  it('marks a busy error and keeps its code, request ID and support line', () => {
    const info = describeError(new HanaError('rate_limited', 'slow down', { requestId: 'r-1' }));
    expect(info).toMatchObject({ demoBusy: true, code: 'rate_limited', requestId: 'r-1' });
    expect(supportLine(info, null, new Date('2026-11-06T00:00:00Z'))).toBe('code=rate_limited requestId=r-1 at=2026-11-06T00:00:00.000Z origin=n/a');
  });

  it('leaves every other error with the message it had', () => {
    const cases: [unknown, RegExp][] = [
      [new HanaError('api_unavailable', 'x', { reason: 'mainnet_demo_unconfirmed' }), /try again in a few seconds/],
      [new HanaError('busy', 'x'), /finishing something else for this wallet/],
      [new HanaError('login_cancelled', 'x'), /The sign-in was cancelled/],
      [new HanaError('popup_blocked', 'x'), /Allow pop-ups/],
      [new HanaError('session_ended', 'x'), /Sign in again/],
      [new ProviderRpcError(4001, 'closed', { code: 4001 }), /You rejected this in Journear Passport, or closed it/],
      [new ProviderRpcError(4100, 'no', { code: 4100, reason: 'mainnet_not_allowed' }), /test networks only/],
      [new Error('boom'), /Something went wrong/],
    ];
    for (const [e, hint] of cases) {
      const info = describeError(e);
      expect(info.demoBusy).toBe(false);
      expect(info.hint).toMatch(hint);
    }
  });

  it('shows the message as a warning, with the technical side in small print', () => {
    const html = renderToStaticMarkup(createElement(BusyNotice, { detail: 'Horizon answered 429' }));
    expect(html).toContain('data-tone="warn"');
    expect(html).toContain('<strong>The demo is busy right now.</strong> Please try again in a few minutes.');
    expect(html).toContain('<div class="details"><span>Horizon answered 429</span></div>');
  });
});

describe('limits with a long wait: key export and identity tokens', () => {
  const exportLimited = new HanaError('rate_limited', 'Too many requests, try again later', { requestId: 'r-9' });

  it('a key export’s limit has its own message, not "busy"', () => {
    const info = describeError(exportLimited, 'key_export');
    expect(info.limit).toBe('Key exports are limited to 3 an hour for each wallet. Please try again later: it can take up to an hour.');
    expect(info.hint).toBe(info.limit);
    expect(info.demoBusy).toBe(false);
    expect(info).toMatchObject({ code: 'rate_limited', requestId: 'r-9' });
  });

  it('says when, if the error carries a retry time', () => {
    const now = 1_000_000;
    expect(limitText(new HanaError('rate_limited', 'x', { retryAfterS: 1500 }), 'key_export', now)).toBe(
      'Key exports are limited to 3 an hour for each wallet. Please try again in about 25 minutes.',
    );
    expect(limitText(new HanaError('rate_limited', 'x', { retryAfterMs: 30_000 }), 'key_export', now)).toMatch(/in about a minute\.$/);
    expect(limitText(new HanaError('rate_limited', 'x', { retryAtMs: now + 40 * 60_000 }), 'key_export', now)).toMatch(/in about 40 minutes\.$/);
    expect(limitText(new ProviderRpcError(-32005, 'x', { code: 'rate_limited', retryAfter: '600' }), 'key_export', now)).toMatch(/in about 10 minutes\.$/);
  });

  it('knows a key export’s limit by Journear’s own words, without being told the call', () => {
    const info = describeError(new HanaError('rate_limited', 'Too many key exports for this account, try again later'));
    expect(info.limit).toMatch(/^Key exports are limited to 3 an hour/);
    expect(info.demoBusy).toBe(false);
  });

  it('identity tokens: per minute and per hour, so it says both', () => {
    expect(describeError(new HanaError('rate_limited', 'x'), 'identity_token').limit).toBe(
      'Identity tokens are limited each minute for every session, and each hour for the whole app. Please try again in a minute. If this keeps showing, the hourly limit is used up: it can take up to an hour.',
    );
    expect(limitText(new HanaError('rate_limited', 'x', { retryAfterS: 7200 }), 'identity_token')).toMatch(/Please try again in about 2 hours\.$/);
  });

  it('only for rate_limited: other failures of the same calls keep their messages', () => {
    expect(describeError(new HanaError('busy', 'An export is already running'), 'key_export')).toMatchObject({ limit: null, demoBusy: false });
    expect(describeError(new HanaError('api_unavailable', 'x'), 'key_export')).toMatchObject({ limit: null, demoBusy: true });
    expect(describeError(new HanaError('identity_unavailable', 'x'), 'identity_token')).toMatchObject({ limit: null, demoBusy: true });
    expect(describeError(new HanaError('session_ended', 'x'), 'identity_token').limit).toBeNull();
    expect(describeError(new HanaError('rate_limited', 'x')).demoBusy).toBe(true); // any other call: "busy"
    expect(describeError(Object.assign(new Error('nope'), { status: 429 }), 'key_export').limit).toBeNull();
  });

  it('reads retry times and puts them in words', () => {
    expect(retryAfterMs(new HanaError('rate_limited', 'x'))).toBeNull();
    expect(retryAfterMs(Object.assign(new Error('x'), { retryAfterS: 90 }))).toBe(90_000);
    expect(retryAfterMs({ data: { retryAfterS: -5 } })).toBeNull();
    expect(retryAfterMs({ data: { retryAfter: 'soon' } })).toBeNull();
    expect(retryAfterMs({ data: { retryAtMs: 50 } }, 100)).toBe(0);
    expect(waitText(0)).toBe('about a minute');
    expect(waitText(61_000)).toBe('about 2 minutes');
    expect(waitText(90 * 60_000)).toBe('about 90 minutes');
    expect(waitText(91 * 60_000)).toBe('about 2 hours');
  });

  it('shows a limit as a warning with its own words and the support details', () => {
    const html = renderToStaticMarkup(createElement(ErrorNoticeView, { info: describeError(exportLimited, 'key_export'), title: 'The key wasn’t exported.', supportId: null }));
    expect(html).toContain('data-tone="warn"');
    expect(html).toContain('<strong>The key wasn’t exported.</strong> Key exports are limited to 3 an hour for each wallet.');
    expect(html).not.toContain('The demo is busy');
    expect(html).toContain('Request ID <code>r-9</code>');
    expect(html).toContain('Copy details for support');
  });

  it('without a title, a limit starts with "Limit reached."', () => {
    const html = renderToStaticMarkup(createElement(ErrorNoticeView, { info: describeError(new HanaError('rate_limited', 'x'), 'identity_token'), supportId: null }));
    expect(html).toContain('<strong>Limit reached.</strong> Identity tokens are limited');
  });

  it('a busy error still shows the busy notice, and others their hint', () => {
    const busy = renderToStaticMarkup(createElement(ErrorNoticeView, { info: describeError(new HanaError('rate_limited', 'x')), supportId: 'HANA-ABCD-EFGH' }));
    expect(busy).toContain('<strong>The demo is busy right now.</strong> Please try again in a few minutes.');
    const other = renderToStaticMarkup(createElement(ErrorNoticeView, { info: describeError(new HanaError('popup_blocked', 'x')), title: 'Not signed.', supportId: null }));
    expect(other).toContain('data-tone="error"');
    expect(other).toContain('<strong>Not signed.</strong> Your browser blocked the Journear Passport window. Allow pop-ups for this site and try again.');
  });
});

describe('what the user reads: the SDK’s userMessage (SDK 0.5.0)', () => {
  it('shows a gas-free action’s refusal as the SDK words it', () => {
    const e = new HanaSponsorError(4100, 'x', { reason: 'budget_exhausted', status: 429 });
    expect(describeError(e).hint).toBe('Journear’s free network fees for this app are used up for today. Try again tomorrow.');
    expect(describeError(e).hint).toBe(e.userMessage);
  });

  it('a gas-free action’s limit has its own message, the SDK’s, not "busy"', () => {
    const e = new HanaSponsorError('rate_limited', 'x', { reason: 'too_many_failures', retryAfterS: 3600 });
    const info = describeError(e, 'evm_sponsored');
    expect(info.limit).toBe('Too many actions failed today. Try again tomorrow.');
    expect(info.demoBusy).toBe(false);
  });

  it('keeps the sample’s closer line where the SDK words a reason only by its code', () => {
    const e = new HanaError(4100, 'x', { reason: 'not_enough_balance', status: 503 });
    expect(e.userMessage).toBe(userMessageFor(4100, undefined));
    expect(describeError(e).hint).toMatch(/low on testnet NEAR/);
  });

  it('shows the SDK’s own sentence for a NEAR relay reason (SDK 0.5.0 from hana-id PR 94)', () => {
    const e = new HanaError(4100, 'x', { reason: 'receiver_not_allowed', status: 400 });
    expect(e.userMessage).not.toBe(userMessageFor(4100, undefined));
    expect(describeError(e).hint).toBe('Journear doesn’t pay the fee for this kind of request. Nothing was sent.');
  });

  it('keeps the sample’s mainnet demo lines (Journear-internal: the SDK doesn’t know the demo)', () => {
    const e = new ProviderRpcError(4100, 'no', { code: 4100, reason: 'mainnet_not_allowed' });
    expect(e.userMessage).toMatch(/test version/);
    expect(describeError(e).hint).toMatch(/mainnet demo/);
  });

  it('a reason the SDK has its own sentence for wins over the sample’s (signed_out)', () => {
    expect(describeError(new HanaError(4900, 'x', { reason: 'signed_out' })).hint).toBe('You were signed out of Journear Passport on this device. Sign in again.');
  });

  it('a log out that could not finish (SDK 0.5.1, logout_incomplete) shows the SDK’s sentence, not the storage hint', () => {
    const e = new HanaError('storage_unavailable', 'x', { reason: 'logout_incomplete' });
    expect(e.userMessage).not.toBe(userMessageFor('storage_unavailable', undefined));
    expect(describeError(e).hint).toBe(e.userMessage);
    expect(describeError(e).hint).toMatch(/signed out in this tab/);
  });

  it('reads a provider error a library rebuilt (no getter) by its Journear code in data.code', () => {
    const wrapped = { code: -32603, message: 'x', data: { code: 'busy', data: { reason: 'sponsor_in_flight' } } };
    expect(sdkSentence(wrapped)).toBe('Your last action is still going through. Wait for it to finish, then try again.');
    expect(describeError(wrapped).hint).toBe('Your last action is still going through. Wait for it to finish, then try again.');
  });

  it('never gives a non-Journear error the SDK’s generic sentence', () => {
    expect(sdkSentence(new Error('boom'))).toBeNull();
    expect(sdkSentence({ code: 429, message: 'Too many requests' })).toBeNull();
    expect(describeError(Object.assign(new Error('x'), { code: 'near_rpc_failed' })).hint).toMatch(/couldn’t read NEAR testnet/);
    expect(describeError(new Error('boom')).hint).toMatch(/send Journear the details below/);
  });
});

describe('why a request wasn’t signed: a 4001’s data.reason (SDK 0.9.0)', () => {
  it('the SDK exports the three reasons the sample words', () => {
    expect([...USER_REJECTED_REASONS].sort()).toEqual(Object.keys(USER_REJECTED_HINTS).sort());
  });

  it.each([
    ['rejected', 'You rejected this in Journear. Nothing was signed.'],
    ['window_closed', 'The Journear window closed before you answered. Nothing was signed.'],
    ['timed_out', 'No answer in 5 minutes, so it timed out. Nothing was signed.'],
  ] as const)('%s, from hana.* and from the EIP-1193 provider', (reason, hint) => {
    expect(describeError(new HanaError(4001, 'User rejected', { reason }))).toMatchObject({ code: '4001', reason, hint, demoBusy: false });
    expect(describeError(new ProviderRpcError(4001, 'User rejected', { reason }))).toMatchObject({ code: '4001', reason, hint });
  });

  it('a missing or unknown reason is unknown, not a Reject: the SDK’s sentence', () => {
    for (const data of [undefined, { reason: 'something_new' }]) {
      const info = describeError(new HanaError(4001, 'User rejected', data));
      expect(info.hint).toBe(userMessageFor(4001, undefined));
      expect(Object.values(USER_REJECTED_HINTS)).not.toContain(info.hint);
    }
  });

  it('a closed sign-in window keeps its own code (login_cancelled), not the 4001 lines', () => {
    const info = describeError(new ProviderRpcError(4001, 'closed', { code: 'login_cancelled', reason: 'window_closed' }));
    expect(info.code).toBe('login_cancelled');
    expect(Object.values(USER_REJECTED_HINTS)).not.toContain(info.hint);
  });

  it('the same names under other codes keep their own meaning', () => {
    expect(describeError(new HanaError('api_unavailable', 'x', { reason: 'timed_out' })).hint).not.toBe(USER_REJECTED_HINTS.timed_out);
  });
});

describe('a 4001 with no known reason: the Tech Lead’s line drops in ahead of the SDK’s sentence', () => {
  const LINE = 'A test line for an unknown 4001.';
  const noKnownReason = [
    ['no data', new HanaError(4001, 'User rejected')],
    ['the vault’s unmatched (sent with no reason)', new HanaError(4001, 'The user rejected the request')],
    ['an unknown reason', new HanaError(4001, 'User rejected', { reason: 'unmatched' })],
    ['from the provider', new ProviderRpcError(4001, 'User rejected', {})],
  ] as const;

  it('is not rendered today: no line set, the SDK’s sentence as before, never the placeholder', () => {
    expect(USER_REJECTED_UNKNOWN_HINT).toBeNull();
    for (const [, e] of noKnownReason) {
      const hint = describeError(e).hint;
      expect(hint).toBe(userMessageFor(4001, undefined));
      expect(hint).not.toContain(USER_REJECTED_UNKNOWN_WORDING_NEEDED);
      expect(hint).not.toContain('wording needed');
    }
  });

  it.each(noKnownReason)('once a line is set, %s never says "rejected"', (_, e) => {
    const hint = describeError(e, undefined, { unknownRejectLine: LINE }).hint;
    expect(hint).toBe(LINE);
    expect(hint).not.toMatch(/reject/i);
  });

  it('leaves the three known reasons, and other codes, as they are', () => {
    for (const reason of USER_REJECTED_REASONS)
      expect(describeError(new HanaError(4001, 'x', { reason }), undefined, { unknownRejectLine: LINE }).hint).toBe(USER_REJECTED_HINTS[reason]);
    expect(describeError(new ProviderRpcError(4001, 'closed', { code: 'login_cancelled' }), undefined, { unknownRejectLine: LINE }).hint).not.toBe(LINE);
    expect(describeError(new HanaError(4100, 'x'), undefined, { unknownRejectLine: LINE }).hint).not.toBe(LINE);
  });
});
