import { HanaError, ProviderRpcError } from '@hana-id/web';
import { describe, expect, it } from 'vitest';
import { describeError, supportLine } from '../src/hana/errors';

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
