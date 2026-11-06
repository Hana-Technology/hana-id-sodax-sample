import { describe, expect, it } from 'vitest';
import { decodeForDisplay } from '../src/identity/jwt';
import { supportIdFromSub } from '../src/identity/support-id';

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

describe('supportIdFromSub', () => {
  it('is the Crockford base32 of the first 5 bytes of the sub', () => {
    expect(supportIdFromSub(`u1_${b64url(new Uint8Array(16))}`)).toBe('HANA-0000-0000');
    expect(supportIdFromSub(`u1_${b64url(new Uint8Array(16).fill(0xff))}`)).toBe('HANA-ZZZZ-ZZZZ');
    // 0x01 0x23 0x45 0x67 0x89 → 00000 00100 10001 10100 01010 11001 11100 01001
    const bytes = new Uint8Array(16);
    bytes.set([0x01, 0x23, 0x45, 0x67, 0x89]);
    expect(supportIdFromSub(`u1_${b64url(bytes)}`)).toBe('HANA-04HM-ASW9');
  });

  it('refuses anything that is not a u1_ sub', () => {
    expect(supportIdFromSub('did:privy:abc')).toBeNull();
    expect(supportIdFromSub('u1_short')).toBeNull();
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
