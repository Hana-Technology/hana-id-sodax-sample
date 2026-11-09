import { describe, expect, it } from 'vitest';
import { supportIdFromSub } from '@hana-id/core/support-id';
import { decodeForDisplay } from '../src/identity/jwt';

describe('supportIdFromSub (from @hana-id/core)', () => {
  it('gives the guide’s test vector', () => {
    expect(supportIdFromSub('u1_ASNFZ4mrze8BI0VniavN7w')).toBe('HANA-04HM-ASW9');
  });

  it('throws a TypeError for anything that is not a sub', () => {
    expect(() => supportIdFromSub('did:privy:abc')).toThrow(TypeError);
  });
});

describe('decodeForDisplay', () => {
  it('decodes header and claims without verifying', () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const token = `${enc({ alg: 'ES256', typ: 'hana-identity+jwt' })}.${enc({ sub: 'u1_x', wallets: [] })}.sig`;
    expect(decodeForDisplay(token)).toEqual({ header: { alg: 'ES256', typ: 'hana-identity+jwt' }, claims: { sub: 'u1_x', wallets: [] } });
  });

  it('rejects something that is not a JWS', () => {
    expect(() => decodeForDisplay('nope')).toThrow(/three/);
  });
});
