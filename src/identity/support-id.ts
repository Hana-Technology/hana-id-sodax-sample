// The Support ID from the identity token's `sub`, as docs/integration.md section 15 describes it: `sub` is "u1_" plus
// the base64url of 16 bytes; the Support ID is "HANA-XXXX-XXXX", the Crockford base32 (most significant bit first) of
// the first 5 of those bytes. Your backend can compute it to show next to its own user records.

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function base64urlToBytes(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export function supportIdFromSub(sub: string): string | null {
  if (!/^u1_[A-Za-z0-9_-]{22}$/.test(sub)) return null;
  const bytes = base64urlToBytes(sub.slice(3));
  if (bytes.length !== 16) return null;
  let acc = 0n;
  for (const b of bytes.subarray(0, 5)) acc = (acc << 8n) | BigInt(b);
  let out = '';
  for (let shift = 35n; shift >= 0n; shift -= 5n) out += CROCKFORD[Number((acc >> shift) & 31n)];
  return `HANA-${out.slice(0, 4)}-${out.slice(4)}`;
}
