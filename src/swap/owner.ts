// A built swap is only safe to send for the wallets it was built for. The page builds intents before the click, and
// the visitor can sign in, sign out, switch account or leave the read-only preview in between, so right before the
// signature the page checks the transaction and the intent against the signed-in Hana addresses. Pure: unit-tested.

export interface BuiltOwnerFields {
  /** The source transaction's sender (EVM `from`, or the Stellar source account). */
  txFrom: string;
  /** The intent's chain-encoded source and destination addresses (Sodax's `intent.srcAddress` / `dstAddress`). */
  intentSrc: string;
  intentDst: string;
}

export interface ExpectedOwner {
  /** The signed-in user's address on the source chain and on the destination chain. */
  srcAddress: string;
  dstAddress: string;
  /** The same two, encoded the way Sodax encodes them in an intent (`encodeAddress(chainKey, address)`). */
  encodedSrc: string;
  encodedDst: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Null when the swap pays from and delivers to the expected wallets; otherwise what doesn't match, in plain words. */
export function ownerMismatch(built: BuiltOwnerFields, expected: ExpectedOwner): string | null {
  if (!same(built.txFrom, expected.srcAddress)) return 'The swap was built to be paid from another wallet.';
  if (!same(built.intentSrc, expected.encodedSrc)) return 'The swap’s intent names another source wallet.';
  if (!same(built.intentDst, expected.encodedDst)) return 'The swap would deliver to another wallet.';
  return null;
}
