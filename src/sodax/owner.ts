// A built swap is only safe to send for the wallets it was built for. The page builds intents before the click, and
// the visitor can sign in, sign out, switch account or leave the read-only preview in between, so right before the
// signature the page checks the transaction and the intent against the signed-in Hana addresses. A bridge has no
// intent: its recipient is an argument of the last hub call in the relay payload, and from Sonic the `route` call must
// carry exactly those hub calls. Pure: unit-tested.
import { decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Hex } from 'viem';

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
  /** The source transaction's sender and its data (hex on Base, Arbitrum and Sonic, base64 transaction XDR on Stellar). */
  txFrom: string;
  txData: string;
  /** The bridged symbol, which picks the vault: USDC (also when absent) or USDT. */
  symbol?: string;
  /** `relayData.payload`: the calls the user's hub wallet runs, ABI-encoded. */
  payload: string;
  /** The page's chains at each end ('base', 'arbitrum', 'stellar', 'sonic'). Without them, neither end is read as Sonic. */
  chain?: string;
  dstChain?: string;
  /** A Sonic source's transaction: where it goes and the S it carries (both checked: the router, and 0). */
  txTo?: string;
  txValue?: bigint;
  /** `relayData.address`: the user's hub wallet (on Sonic, their own router wallet), which the first call pays. */
  hubWallet?: string;
  /** The token and amount the bridge spends on the source, and exactly what the recipient gets (its decimals). */
  srcToken?: string;
  amount?: bigint;
  delivered?: bigint;
  /**
   * From Sonic: the user's router wallet as the page read it on its own (`hubProvider.getUserHubWalletAddress`), which
   * `relayData.address` and the `route`'s first call must both name.
   */
  routerWallet?: string;
}

export interface ExpectedBridgeOwner {
  srcAddress: string;
  /** The signed-in user's destination address, encoded the way Sodax encodes a recipient (`encodeAddress(chainKey, address)`). */
  encodedDst: string;
}

/** Sonic's USDC and USDT, the tokens this page bridges to Sonic (src/sodax/tokens.ts `sonic:USDC`, `sonic:USDT`). */
export const SONIC_USDC = '0x29219dd400f2Bf60E5a23d13Be72B486D4038894';
export const SONIC_USDT = '0x6047828dc181963ba44974801FF68e538dA5eaF9';
/** Sodax's wallet router on Sonic: a bridge from Sonic is a `route` call to it (@sodax/sdk 2.4.0 `walletRouter`). */
export const SONIC_WALLET_ROUTER = '0xC67C3e55c665E78b25dc9829B3Aa5af47d914733';

/** Sodax's USDC vault (sodaUSDC) on the hub: every USDC bridge deposits into it and withdraws from it. */
export const SODA_USDC_VAULT = '0xAbbb91c0617090F0028BDC27597Cd0D038F3A833';
/** Sodax's USDT vault (sodaUSDT) on the hub, the same for every USDT bridge (Journear's SODAX_BRIDGE_VAULTS). */
export const SODA_USDT_VAULT = '0xbDf1F453FCB61424011BBDDCB96cFDB30f3Fe876';
/** Sodax's hub asset manager on Sonic: pays a bridge out to another network. */
export const HUB_ASSET_MANAGER = '0x60c5681bD1DB4e50735c4cA3386005A4BA4937C0';

/**
 * Each page network's USDC as the hub holds it: its hub asset and the decimals the bridge scales from (@sodax/sdk 2.4.0,
 * `findSupportedTokenBySymbol(chain, 'USDC')`; test/sonic-bridge-owner.test.ts holds them equal). On Sonic the hub asset
 * is Sonic's USDC itself.
 */
export const USDC_HUB: Readonly<Record<string, { hubAsset: string; decimals: number }>> = {
  base: { hubAsset: '0x72E852545B024ddCbc5b70C1bCBDAA025164259C', decimals: 6 },
  arbitrum: { hubAsset: '0xdB7BdA65c3a1C51D64dC4444e418684677334109', decimals: 6 },
  stellar: { hubAsset: '0x348007B53F25A9A857aB8eA81ec9E3CCBCf440f2', decimals: 7 },
  sonic: { hubAsset: SONIC_USDC, decimals: 6 },
};

/**
 * Each USDT end as the hub holds it: Base's and Arbitrum's USDT hub assets and Sonic's USDT itself, 6 decimals each
 * (Journear's SODAX_USDT_VAULT_MEMBERS and SODAX_USDT_VAULT_HUB_MEMBER; test/arbitrum.test.ts holds them equal to
 * @sodax/sdk 2.4.0's). Stellar has no USDT.
 */
export const USDT_HUB: Readonly<Record<string, { hubAsset: string; decimals: number }>> = {
  base: { hubAsset: '0x23889bD0e8E718D47a72FdD8B82DA39ec856240F', decimals: 6 },
  arbitrum: { hubAsset: '0x3C0a80C6a1110fC80309382b3989eC626c135eE9', decimals: 6 },
  sonic: { hubAsset: SONIC_USDT, decimals: 6 },
};

/** Each bridged symbol's vault, its ends and its token on Sonic (what a bridge to Sonic pays out in). */
const VAULTS: Readonly<Record<string, { vault: string; hub: Readonly<Record<string, { hubAsset: string; decimals: number }>>; onSonic: string }>> = {
  USDC: { vault: SODA_USDC_VAULT, hub: USDC_HUB, onSonic: SONIC_USDC },
  USDT: { vault: SODA_USDT_VAULT, hub: USDT_HUB, onSonic: SONIC_USDT },
};

const VAULT = parseAbi(['function deposit(address token, uint256 amount)', 'function withdraw(address token, uint256 amount)']);
const APPROVE_CALL = parseAbi(['function approve(address spender, uint256 amount)']);

/**
 * The hub calls @sodax/sdk 2.4.0's `buildBridgeData` makes for a USDC bridge with no partner fee, or null for a pair
 * this page doesn't bridge: approve the vault and deposit the source's hub asset, withdraw the destination's
 * (`amount` scaled to the vault's 18 decimals), then pay out: a plain USDC `transfer` on Sonic, or the hub asset
 * manager's `transfer` to another network. `delivered` is what the payout must be (the withdrawal back in the
 * destination's decimals).
 */
export function usdcBridgeTemplate(chain: string, dstChain: string, encodedDst: string, amount: bigint): { payload: string; delivered: bigint } | null {
  return bridgeTemplate('USDC', chain, dstChain, encodedDst, amount);
}

/** The same for `symbol`'s vault: USDC (usdcBridgeTemplate) or USDT, through the sodaUSDT vault. Null for anything else. */
export function bridgeTemplate(symbol: string, chain: string, dstChain: string, encodedDst: string, amount: bigint): { payload: string; delivered: bigint } | null {
  const v = Object.hasOwn(VAULTS, symbol) ? VAULTS[symbol]! : null;
  const src = v && Object.hasOwn(v.hub, chain) ? v.hub[chain] : undefined;
  const dst = v && Object.hasOwn(v.hub, dstChain) ? v.hub[dstChain] : undefined;
  if (!v || !src || !dst || chain === dstChain || amount <= 0n) return null;
  const w = amount * 10n ** BigInt(18 - src.decimals);
  const delivered = w / 10n ** BigInt(18 - dst.decimals);
  const call = (address: string, data: Hex) => [address as Hex, 0n, data] as const;
  const calls = [
    call(src.hubAsset, encodeFunctionData({ abi: APPROVE_CALL, functionName: 'approve', args: [v.vault as Hex, amount] })),
    call(v.vault, encodeFunctionData({ abi: VAULT, functionName: 'deposit', args: [src.hubAsset as Hex, amount] })),
    call(v.vault, encodeFunctionData({ abi: VAULT, functionName: 'withdraw', args: [dst.hubAsset as Hex, w] })),
    dstChain === 'sonic'
      ? call(v.onSonic, encodeFunctionData({ abi: ERC20, functionName: 'transfer', args: [encodedDst as Hex, delivered] }))
      : call(HUB_ASSET_MANAGER, encodeFunctionData({ abi: HUB_TRANSFER, functionName: 'transfer', args: [dst.hubAsset as Hex, encodedDst as Hex, delivered, '0x'] })),
  ];
  return { payload: encodeAbiParameters(HUB_CALLS, [calls]), delivered };
}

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
 * the bridged token on Sonic itself (`symbol`: USDC unless said), with no S attached.
 */
export function bridgeRecipient(payload: string, toSonic = false, symbol = 'USDC'): string | null {
  const last = hubCalls(payload)?.at(-1);
  if (!last) return null;
  try {
    if (toSonic) {
      const onSonic = Object.hasOwn(VAULTS, symbol) ? VAULTS[symbol]!.onSonic : null;
      if (!onSonic || !same(last[0], onSonic) || last[1] !== 0n) return null;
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
  if (!built.hubWallet || !built.srcToken || built.amount === undefined || !built.routerWallet) return bad;
  // The router wallet the SDK built for must be the one the page read on its own.
  if (!same(built.hubWallet, built.routerWallet)) return bad;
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
    if (!same(to, built.hubWallet) || !same(to, built.routerWallet) || amount !== built.amount) return bad;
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
  const symbol = built.symbol ?? 'USDC';
  const recipient = bridgeRecipient(built.payload, built.dstChain === 'sonic', symbol);
  if (recipient === null) return 'The bridge’s delivery instructions couldn’t be read.';
  if (!same(recipient, expected.encodedDst)) return 'The bridge would deliver to another wallet.';
  // Every hub call, exactly as Sodax's SDK makes them for this pair and amount with no partner fee: no extra call, the
  // right vault, the right withdrawal and payout, and the amount the page shows.
  const template = built.chain && built.dstChain && built.amount !== undefined ? bridgeTemplate(symbol, built.chain, built.dstChain, expected.encodedDst, built.amount) : null;
  if (!template || !same(template.payload, built.payload) || built.delivered !== template.delivered) return 'The bridge’s hub calls aren’t the ones this page expects.';
  // The payload checked above is only what gets signed if the transaction carries it: inside the deposit on Base and
  // Arbitrum and Stellar, as the calls after the first in the `route` on Sonic.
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
