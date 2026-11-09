import { HanaError, ProviderRpcError } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { describeError, isMainnetRefusal, MAINNET_REFUSAL_REASONS, supportLine, usdNumber, usdText } from '../src/hana/errors';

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
