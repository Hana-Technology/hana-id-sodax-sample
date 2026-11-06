// Reads an identity token's header and claims FOR DISPLAY ONLY. Decoding is not verifying: anyone can make a token that
// decodes. Your backend must verify it against Hana's JWKS (server/verify.ts) before trusting a single claim.

export interface DecodedToken {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
}

function b64urlToString(part: string): string {
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function decodeForDisplay(token: string): DecodedToken {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Not a compact JWS (expected three dot-separated parts)');
  return { header: JSON.parse(b64urlToString(parts[0]!)), claims: JSON.parse(b64urlToString(parts[1]!)) };
}
