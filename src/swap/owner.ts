// A built swap is only safe to send for the wallets it was built for. The page builds intents before the click, and
// the visitor can sign in, sign out, switch account or leave the read-only preview in between, so right before the
// signature the page checks the transaction and the intent against the signed-in Hana addresses. A bridge has no
// intent: its recipient is an argument of the last hub call in the relay payload. Pure: unit-tested.
import { decodeAbiParameters, decodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';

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

export interface BuiltBridgeFields {
  /** The source transaction's sender and its data (hex on Base, base64 transaction XDR on Stellar). */
  txFrom: string;
  txData: string;
  /** `relayData.payload`: the calls the user's hub wallet runs, ABI-encoded. */
  payload: string;
}

export interface ExpectedBridgeOwner {
  srcAddress: string;
  /** The signed-in user's destination address, encoded the way Sodax encodes a recipient (`encodeAddress(chainKey, address)`). */
  encodedDst: string;
}

const HUB_CALLS = parseAbiParameters('(address,uint256,bytes)[]');
const HUB_TRANSFER = parseAbi(['function transfer(address token, bytes to, uint256 amount, bytes data)']);

/** The recipient the bridge's last hub call pays (hub asset manager `transfer`), as hex; null when it isn't that call. */
export function bridgeRecipient(payload: string): string | null {
  try {
    const [calls] = decodeAbiParameters(HUB_CALLS, payload as Hex);
    const last = calls.at(-1);
    if (!last) return null;
    return decodeFunctionData({ abi: HUB_TRANSFER, data: last[2] }).args[1];
  } catch {
    return null;
  }
}

function hexOfTxData(data: string): string {
  if (data.startsWith('0x')) return data.slice(2).toLowerCase();
  try {
    return Array.from(atob(data), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

/** Null when the bridge pays from and delivers to the expected wallets; otherwise what doesn't match, in plain words. */
export function bridgeOwnerMismatch(built: BuiltBridgeFields, expected: ExpectedBridgeOwner): string | null {
  if (!same(built.txFrom, expected.srcAddress)) return 'The bridge was built to be paid from another wallet.';
  const recipient = bridgeRecipient(built.payload);
  if (recipient === null) return 'The bridge’s delivery instructions couldn’t be read.';
  if (!same(recipient, expected.encodedDst)) return 'The bridge would deliver to another wallet.';
  // The payload checked above is only what gets signed if the transaction carries it.
  if (!hexOfTxData(built.txData).includes(built.payload.replace(/^0x/, '').toLowerCase())) return 'The bridge’s transaction doesn’t carry the delivery instructions just checked.';
  return null;
}
