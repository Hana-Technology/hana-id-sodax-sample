import { HanaError, ProviderRpcError } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BUSY_MESSAGE, describeError, isBusy, isMainnetRefusal, MAINNET_REFUSAL_REASONS, supportLine, usdNumber, usdText } from '../src/hana/errors';
import { SODAX_UNAVAILABLE_CODE } from '../src/sodax/cooldown';
import { BusyNotice } from '../src/ui/Notice';

describe('describeError', () => {
  it('reads a HanaError with its API request ID (D405)', () => {
    const info = describeError(new HanaError('rate_limited', 'slow down', { requestId: '8d1f2c3a4b5e6f70-SIN' }));
    expect(info).toMatchObject({ code: 'rate_limited', requestId: '8d1f2c3a4b5e6f70-SIN', reason: null, rpcCode: null });
    expect(info.hint).toMatch(/Wait a minute/);
  });

  it('reads an EIP-1193 error: numeric code, Hana code and reason in data', () => {
    const info = describeError(new ProviderRpcError(4100, 'no', { code: 4100, reason: 'mainnet_not_allowed' }));
    expect(info.code).toBe('4100');
    expect(info.reason).toBe('mainnet_not_allowed');
    expect(info.hint).toMatch(/test networks only/);
  });

  it('explains a cap refusal with Hana’s value and the cap', () => {
    const info = describeError(new ProviderRpcError(4100, 'over', { code: 4100, reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' }));
    expect(info).toMatchObject({ code: '4100', reason: 'mainnet_demo_over_cap', usd: '$12.40', capUsd: '$9.99' });
    expect(info.hint).toBe(
      'Hana values this request at $12.40, over its mainnet demo limit of $9.99 per transaction (fee included). Nothing was signed: try a smaller amount.',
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
  it('names the setting when email sharing is off for the app', () => {
    expect(describeError(new HanaError('email_sharing_unavailable', 'x', { reason: 'off' })).hint).toMatch(/partner portal/);
  });
  it('asks the user to sign in again when Hana has no address', () => {
    expect(describeError(new HanaError('email_sharing_unavailable', 'x', { reason: 'no_address' })).hint).toMatch(/Sign in again/);
  });
  it('explains busy during a sign-in', () => {
    expect(describeError(new HanaError('busy', 'x')).hint).toMatch(/sign-in/);
  });
});

describe('the "busy" state: limits, quotas and outages', () => {
  it('has one message', () => {
    expect(BUSY_MESSAGE).toBe('The demo is busy right now. Please try again in a few minutes.');
  });

  it.each([
    ['Hana rate_limited', new HanaError('rate_limited', 'slow down', { requestId: 'r-1' })],
    ['Hana rate_limited with a reason', new HanaError('rate_limited', 'x', { reason: 'any_reason' })],
    ['Hana api_unavailable', new HanaError('api_unavailable', 'down')],
    ['Hana api_unavailable: email service', new HanaError('api_unavailable', 'x', { reason: 'email_match_unavailable' })],
    ['Hana api_unavailable: NEAR providers', new HanaError('api_unavailable', 'x', { reason: 'path_unconfirmed' })],
    ['Hana identity_unavailable', new HanaError('identity_unavailable', 'x')],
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
    ['Hana busy with a sign-in', new HanaError('busy', 'x')],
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
      [new HanaError('busy', 'x'), /busy with a sign-in or a key export/],
      [new HanaError('login_cancelled', 'x'), /Sign-in was cancelled/],
      [new HanaError('popup_blocked', 'x'), /Allow pop-ups/],
      [new HanaError('session_ended', 'x'), /Sign in again/],
      [new ProviderRpcError(4001, 'closed', { code: 4001 }), /declined or the Hana window was closed/],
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
