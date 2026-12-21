// A built swap is only safe to send for the wallets it was built for. The page builds intents before the click, and
// the visitor can sign in, sign out, switch account or leave the read-only preview in between, so right before the
// signature the page checks the transaction and the intent against the signed-in Hana addresses. A bridge has no
// intent: its recipient is an argument of the last hub call in the relay payload, and from Sonic the `route` call must
// carry exactly those hub calls. Pure: unit-tested.
import { decodeAbiParameters, decodeFunctionData, encodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';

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
  /** The source transaction's sender and its data (hex on Base and Sonic, base64 transaction XDR on Stellar). */
  txFrom: string;
  txData: string;
  /** `relayData.payload`: the calls the user's hub wallet runs, ABI-encoded. */
  payload: string;
  /** The page's chains at each end ('base', 'stellar', 'sonic'). Without them, neither end is read as Sonic. */
  chain?: string;
  dstChain?: string;
  /** A Sonic source's transaction: where it goes and the S it carries (both checked: the router, and 0). */
  txTo?: string;
  txValue?: bigint;
  /** `relayData.address`: the user's hub wallet (on Sonic, their own router wallet), which the first call pays. */
  hubWallet?: string;
  /** The token and amount the bridge spends on the source. */
  srcToken?: string;
  amount?: bigint;
}

export interface ExpectedBridgeOwner {
  srcAddress: string;
  /** The signed-in user's destination address, encoded the way Sodax encodes a recipient (`encodeAddress(chainKey, address)`). */
  encodedDst: string;
}

/** Sonic's USDC, the only token this page bridges to Sonic (src/tokens.ts `sonic:USDC`). */
export const SONIC_USDC = '0x29219dd400f2Bf60E5a23d13Be72B486D4038894';
/** Sodax's wallet router on Sonic: a bridge from Sonic is a `route` call to it (@sodax/sdk 2.4.0 `walletRouter`). */
export const SONIC_WALLET_ROUTER = '0xC67C3e55c665E78b25dc9829B3Aa5af47d914733';

type HubCall = readonly [`0x${string}`, bigint, `0x${string}`];

const HUB_CALLS = parseAbiParameters('(address,uint256,bytes)[]');
const HUB_TRANSFER = parseAbi(['function transfer(address token, bytes to, uint256 amount, bytes data)']);
const ERC20 = parseAbi(['function transfer(address to, uint256 amount)', 'function transferFrom(address from, address to, uint256 amount)']);
const ROUTE = parseAbi(['function route((address addr, uint256 value, bytes data)[] calls)']);

function hubCalls(payload: string): readonly HubCall[] | null {
  try {
    return decodeAbiParameters(HUB_CALLS, payload as Hex)[0] as readonly HubCall[];
  } catch {
    return null;
  }
}

/**
 * The recipient the bridge's last hub call pays, as hex; null when it isn't the expected call. To another network: the
 * hub asset manager's `transfer(token, to, amount, data)`. To Sonic (`toSonic`): a plain `transfer(to, amount)` on
 * Sonic's USDC itself, with no S attached.
 */
export function bridgeRecipient(payload: string, toSonic = false): string | null {
  const last = hubCalls(payload)?.at(-1);
  if (!last) return null;
  try {
    if (toSonic) {
      if (!same(last[0], SONIC_USDC) || last[1] !== 0n) return null;
      const call = decodeFunctionData({ abi: ERC20, data: last[2] });
      return call.functionName === 'transfer' ? call.args[0] : null;
    }
    return decodeFunctionData({ abi: HUB_TRANSFER, data: last[2] }).args[1];
  } catch {
    return null;
  }
}

/**
 * Null when a bridge from Sonic carries exactly the hub calls checked: `route` on Sodax's router, with no S, whose
 * first call pulls `amount` of the source token from the user into their own router wallet (`transferFrom(user,
 * hubWallet, amount)`), followed by the payload's calls, each the same, in the same order. Otherwise why not.
 */
export function sonicRouteMismatch(built: BuiltBridgeFields, srcAddress: string): string | null {
  const bad = 'The bridge’s Sonic transaction isn’t the one just checked.';
  if (!built.txTo || !same(built.txTo, SONIC_WALLET_ROUTER) || built.txValue !== 0n) return bad;
  if (!built.hubWallet || !built.srcToken || built.amount === undefined) return bad;
  const payload = hubCalls(built.payload);
  if (!payload) return bad;
  let calls: readonly { addr: string; value: bigint; data: string }[];
  try {
    const decoded = decodeFunctionData({ abi: ROUTE, data: built.txData as Hex });
    calls = decoded.args[0];
    // Nothing after the call's own arguments: what is signed is exactly what was read.
    if (encodeFunctionData({ abi: ROUTE, functionName: 'route', args: [calls as never] }).toLowerCase() !== built.txData.toLowerCase()) return bad;
  } catch {
    return bad;
  }
  const [first, ...rest] = calls;
  if (!first || !same(first.addr, built.srcToken) || first.value !== 0n) return bad;
  try {
    const pull = decodeFunctionData({ abi: ERC20, data: first.data as Hex });
    if (pull.functionName !== 'transferFrom') return bad;
    const [from, to, amount] = pull.args;
    if (!same(from, srcAddress)) return 'The bridge was built to be paid from another wallet.';
    if (!same(to, built.hubWallet) || amount !== built.amount) return bad;
  } catch {
    return bad;
  }
  if (rest.length !== payload.length) return bad;
  for (let k = 0; k < rest.length; k++) {
    const [addr, value, data] = payload[k]!;
    if (!same(rest[k]!.addr, addr) || rest[k]!.value !== value || !same(rest[k]!.data, data)) return bad;
  }
  return null;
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
  const recipient = bridgeRecipient(built.payload, built.dstChain === 'sonic');
  if (recipient === null) return 'The bridge’s delivery instructions couldn’t be read.';
  if (!same(recipient, expected.encodedDst)) return 'The bridge would deliver to another wallet.';
  // The payload checked above is only what gets signed if the transaction carries it: inside the deposit on Base and
  // Stellar, as the calls after the first in the `route` on Sonic.
  if (built.chain === 'sonic') return sonicRouteMismatch(built, expected.srcAddress);
  if (!hexOfTxData(built.txData).includes(built.payload.replace(/^0x/, '').toLowerCase())) return 'The bridge’s transaction doesn’t carry the delivery instructions just checked.';
  return null;
}

const APPROVE = parseAbi(['function approve(address spender, uint256 amount)']);

export interface ExpectedApproval {
  /** Who signs it, which token it is on, whom it allows, and exactly how much (0 for the reset). */
  owner: string;
  token: string;
  spender: string;
  amount: bigint;
}

/**
 * Null when `tx` is exactly `approve(spender, amount)` on `token`, from `owner`, with no coin attached; otherwise why
 * not. Sodax builds the approval; the page reads it back before Journear is asked to sign it.
 */
export function approvalMismatch(tx: { from: string; to: string; value: bigint | string | number; data: string }, expected: ExpectedApproval): string | null {
  const bad = 'Sodax’s approval isn’t the one this page expects, so it wasn’t offered for signing.';
  if (!same(tx.from, expected.owner) || !same(tx.to, expected.token) || BigInt(tx.value) !== 0n) return bad;
  try {
    const call = decodeFunctionData({ abi: APPROVE, data: tx.data as Hex });
    const [spender, amount] = call.args;
    if (!same(spender, expected.spender) || amount !== expected.amount) return bad;
    // Nothing after the arguments.
    if (encodeFunctionData({ abi: APPROVE, functionName: 'approve', args: [spender, amount] }).toLowerCase() !== tx.data.toLowerCase()) return bad;
  } catch {
    return bad;
  }
  return null;
}
