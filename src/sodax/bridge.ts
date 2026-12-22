// Sodax's stablecoin bridge between Base, Arbitrum, Stellar and Sonic: USDC on one chain for USDC on the other, 1:1,
// through a shared vault on Sodax's hub (Sonic), and USDT between Base, Arbitrum and Sonic the same way through Sodax's
// USDT vault (offered only once Journear lists USDT: src/swap/routes.ts USDT_GATE). A bridge to Sonic ends with a plain
// transfer of the token on Sonic to the user's EVM address; a bridge from Sonic is two Sonic transactions: an approval of the user's own router wallet, then the router's
// `route` call (S6 plan 3.9). There is no solver, no intent and no deadline. Every function here except the send (which
// is `sendSwap`, shared with swaps) is a Sodax read or builds an unsigned transaction.
//
// The order a page follows, mirroring swap.ts:
// 1. bridgeLimit()                    how much Sodax's vault can move right now
// 2. checkBridgeApproval()            the token on Base or Arbitrum needs an allowance for Sodax's asset manager
//                                     there, on Sonic for the user's router wallet; Stellar needs none
// 3. buildBridge()                    createBridgeIntent({ raw: true }): the exact transaction, built BEFORE the click
// 4. sendSwap()                       in the click, synchronously: Hana's approval window opens in that click
// 5. submitBridge()                   hands the sent transaction to Sodax's relay (backend first, client relay fallback)
// 6. bridgeStatus()                   polled while the page watches the destination balance
//
// `sodax.bridge.bridge({ raw: false, walletProvider })` does 3–5 in one call, but it awaits building and simulation
// before it signs, so Hana's window would open outside the click.
//
// Sodax's `executed` means settled on the hub, not delivered: the recipient gets the funds in a second hop from the
// hub. Only the destination balance going up says the bridge is done (src/swap/useSwapTracker.ts).
import './polyfills';
import {
  DETAILED_STATUS_NOT_DELIVERED,
  encodeAddress,
  relayTxAndWaitPacket,
  type BridgeLimit,
  type CreateBridgeIntentParams,
  type DetailedBridgeStatus,
  type EvmRawTransaction,
  type RelayExtraData,
  type StellarRawTransaction,
  type XToken,
} from '@sodax/sdk';
import { bridgeOutput, withinBridgeLimit } from '../swap/limits';
import { bridgeOwnerMismatch } from '../swap/owner';
import { isEvmChain, type DemoChain } from '../tokens';
import { canBridge } from '../swap/routes';
import { askTwice, BRIDGE_LIMIT, isSodaxTransportFailure, noteSodaxAnswered, noteSodaxFailure, SODAX_UNAVAILABLE_CODE, sodaxCooldownLeft, sodaxUnavailableMessage } from './cooldown';
import { getSodax } from './sodax';
import { approvalFrom, assetManagerOf, chainKeyOf, checkedApproval, failed, isSourceChain, type ApprovalResult, type SodaxFailure, type SourceChain, type SubmitResult, type SwapPair } from './swap';

export interface BridgeArgs {
  pair: SwapPair;
  /** The user's address on the source chain (pays) and on the destination chain (receives). */
  srcAddress: string;
  dstAddress: string;
  amountIn: bigint;
}

const NOT_BRIDGEABLE = 'NOT_BRIDGEABLE';
const unavailable = (): SodaxFailure => ({ ok: false, code: SODAX_UNAVAILABLE_CODE, message: sodaxUnavailableMessage() });
const notBridgeable = (pair: SwapPair): SodaxFailure => ({ ok: false, code: NOT_BRIDGEABLE, message: `Sodax can’t bridge ${pair.from.symbol} to ${pair.to.symbol}.` });

function intentParams(a: BridgeArgs) {
  return { srcAddress: a.srcAddress, srcToken: a.pair.from.sodaxAddress, amount: a.amountIn, dstToken: a.pair.to.sodaxAddress, recipient: a.dstAddress };
}

type SourceKey = ReturnType<typeof chainKeyOf<SourceChain>>;

/**
 * `createBridgeIntent`'s params for the pair's two chains, with no partner fee (none is configured, and no
 * `extras.partnerFee` is passed). Exported for tests; the page goes through the functions below.
 */
export function bridgeParams(a: BridgeArgs): CreateBridgeIntentParams<SourceKey> {
  const src = a.pair.from.chain;
  if (!isSourceChain(src)) throw new Error(`No bridges from ${src} here`);
  return { srcChainKey: chainKeyOf(src), dstChainKey: chainKeyOf(a.pair.to.chain), ...intentParams(a) } as CreateBridgeIntentParams<SourceKey>;
}

type Sodax = Awaited<ReturnType<typeof getSodax>>;

/** The pair as Sodax's own tokens, or null when this isn't a pair Sodax can bridge (its config decides, not just the symbols). */
function sodaxPair(sodax: Sodax, pair: SwapPair): { from: XToken; to: XToken } | null {
  if (!canBridge(pair.from, pair.to)) return null;
  const from = sodax.config.findSupportedTokenBySymbol(chainKeyOf(pair.from.chain), pair.from.symbol);
  const to = sodax.config.findSupportedTokenBySymbol(chainKeyOf(pair.to.chain), pair.to.symbol);
  if (!from || !to || !sodax.bridge.isBridgeable({ from, to })) return null;
  return { from, to };
}

export type BridgeLimitResult = { ok: true; limit: BridgeLimit } | SodaxFailure;

async function readLimit(sodax: Sodax, pair: SwapPair): Promise<BridgeLimitResult> {
  const tokens = sodaxPair(sodax, pair);
  if (!tokens) return notBridgeable(pair);
  const r = await sodax.bridge.getBridgeableAmount(tokens.from, tokens.to);
  return r.ok ? { ok: true, limit: r.value } : failed(r.error);
}

/**
 * How much Sodax can bridge for this pair right now: the vault's deposit room or the destination's reserve, whichever is
 * smaller. Compare with `limit.decimals` (limits.ts `withinBridgeLimit`), which isn't necessarily the token's. The page
 * reads it by itself on every pair, so it waits out the Sodax cooldown; a read goes to Sonic's RPC, so a failure doesn't
 * start one. A failed read is asked once more. `signal`: not wanted any more.
 */
export async function bridgeLimit(pair: SwapPair, signal?: AbortSignal): Promise<BridgeLimitResult> {
  if (sodaxCooldownLeft() > 0) return unavailable();
  const sodax = await getSodax();
  if (!sodaxPair(sodax, pair)) return notBridgeable(pair);
  return askTwice<BridgeLimitResult>(BRIDGE_LIMIT, { ask: () => readLimit(sodax, pair), failed: (r) => !r.ok, paused: unavailable, signal });
}

/**
 * USDC or USDT on Base, Arbitrum or Sonic needs an allowance before the bridge: on Base and Arbitrum for Sodax's asset
 * manager there (an allowance from an earlier swap counts: same spender), on Sonic for the user's own router wallet (not the swap's spender, so a swap's
 * allowance doesn't count). Sodax's `bridge.isAllowanceValid` checks it; `bridge.buildApproveTxs` builds the approval,
 * with a reset to 0 first when the token needs one (the raw form of `bridge.approve`). A Stellar source needs none:
 * Sodax's approve would build a trustline instead, so it is never called for one.
 */
export async function checkBridgeApproval(a: BridgeArgs): Promise<ApprovalResult> {
  if (a.pair.from.kind !== 'erc20' || !isEvmChain(a.pair.from.chain)) return { ok: true, needed: false };
  const sodax = await getSodax();
  const params = bridgeParams(a);
  const valid = await sodax.bridge.isAllowanceValid({ params, raw: true });
  if (!valid.ok) return failed(valid.error);
  if (valid.value) return { ok: true, needed: false };
  const txs = await sodax.bridge.buildApproveTxs({ params, raw: true });
  if (!txs.ok) return failed(txs.error);
  // The bridge's spender: on Sonic the user's own router wallet (the SDK's hub provider derives it, and has it cached from
  // the call above), on Base and Arbitrum the asset manager there.
  const spender =
    a.pair.from.chain === 'sonic'
      ? await sodax.bridge.hubProvider.getUserHubWalletAddress(a.srcAddress as `0x${string}`, chainKeyOf('sonic'))
      : assetManagerOf(sodax, a.pair.from.chain);
  return checkedApproval(approvalFrom(txs.value as { approveTx?: unknown; resetTx?: unknown }), { owner: a.srcAddress, token: a.pair.from.sodaxAddress, spender, amount: a.amountIn });
}

/** A built bridge is sent within this long, or built again, which re-reads Sodax's limit. A bridge has no refund path. */
export const BRIDGE_TTL_MS = 120_000;

export const isBridgeStale = (built: { builtAt: number }, now = Date.now()): boolean => now - built.builtAt >= BRIDGE_TTL_MS;

export interface BuiltBridge {
  /** When it was built, for BRIDGE_TTL_MS. */
  builtAt: number;
  chain: DemoChain;
  /** The chain the output is delivered on. */
  dstChain: DemoChain;
  /** The addresses it was built for: it pays from `srcAddress` and delivers to `dstAddress`. */
  srcAddress: string;
  dstAddress: string;
  /**
   * What the source wallet sends: a call to Sodax's asset manager (Base, Arbitrum), the router's `route` (Sonic), or an assembled
   * Soroban transaction (Stellar), with no gas limit added.
   */
  tx: EvmRawTransaction | StellarRawTransaction;
  /** The user's hub wallet and the calls it runs on the hub. */
  relayData: RelayExtraData;
  amountIn: bigint;
  /** The token it spends on the source (Sodax's address for it). */
  srcToken: string;
  /** Its symbol, which picks the vault: USDC (absent: USDC) or USDT. */
  symbol?: string;
  /** From Sonic: the user's router wallet, read on its own (not from the build), for the click's check. */
  routerWallet?: string;
  /** Exactly what the recipient gets, in the destination token's decimals. */
  delivered: bigint;
}

export type BridgeBuildResult = { ok: true; bridge: BuiltBridge } | SodaxFailure;

/**
 * Builds the bridge WITHOUT signing (`raw: true`): Sodax returns the exact transaction the source wallet has to send.
 * The limit is read again first, because it can have changed since the page showed it and Sodax's call doesn't check it.
 * On Stellar the transaction is already simulated, which needs the account to hold the input, and it pins the account's
 * sequence number: rebuild after any other Stellar transaction.
 */
export async function buildBridge(a: BridgeArgs): Promise<BridgeBuildResult> {
  if (sodaxCooldownLeft() > 0) return unavailable();
  const sodax = await getSodax();
  const limit = await readLimit(sodax, a.pair);
  if (!limit.ok) return limit;
  if (!withinBridgeLimit(a.amountIn, a.pair.from.decimals, limit.limit)) {
    return { ok: false, code: 'OVER_BRIDGE_LIMIT', message: 'Sodax can’t bridge that much right now: its limit for this pair is lower.' };
  }
  const r = await sodax.bridge.createBridgeIntent({ params: bridgeParams(a), raw: true });
  if (!r.ok) return failed(r.error);
  let routerWallet: string | undefined;
  if (a.pair.from.chain === 'sonic') {
    try {
      routerWallet = await sodax.bridge.hubProvider.getUserHubWalletAddress(a.srcAddress as `0x${string}`, chainKeyOf('sonic'));
    } catch (e) {
      return failed(e);
    }
  }
  return {
    ok: true,
    bridge: {
      builtAt: Date.now(),
      chain: a.pair.from.chain,
      dstChain: a.pair.to.chain,
      srcAddress: a.srcAddress,
      dstAddress: a.dstAddress,
      tx: r.value.tx as EvmRawTransaction | StellarRawTransaction,
      relayData: r.value.relayData,
      amountIn: a.amountIn,
      srcToken: a.pair.from.sodaxAddress,
      symbol: a.pair.from.symbol,
      ...(routerWallet ? { routerWallet } : {}),
      delivered: bridgeOutput(a.amountIn, a.pair.from.decimals, a.pair.to.decimals),
    },
  };
}

/**
 * Null when `built` pays from `owner.srcAddress` and delivers to `owner.dstAddress` (the signed-in user's wallets on the
 * two chains); otherwise why not. Synchronous, so the click handler can call it before the send.
 */
export function checkBridgeBuiltFor(built: BuiltBridge, owner: { srcAddress: string; dstAddress: string }): string | null {
  let encodedDst: string;
  try {
    encodedDst = encodeAddress(chainKeyOf(built.dstChain), owner.dstAddress);
  } catch {
    return 'The signed-in wallet’s addresses couldn’t be checked against the bridge.';
  }
  const evm = built.chain !== 'stellar' ? (built.tx as EvmRawTransaction) : null;
  return bridgeOwnerMismatch(
    {
      txFrom: built.tx.from,
      txData: built.tx.data,
      payload: built.relayData.payload,
      chain: built.chain,
      dstChain: built.dstChain,
      txTo: evm?.to,
      txValue: evm ? BigInt(evm.value) : undefined,
      hubWallet: built.relayData.address,
      srcToken: built.srcToken,
      symbol: built.symbol,
      amount: built.amountIn,
      delivered: built.delivered,
      routerWallet: built.routerWallet,
    },
    { srcAddress: owner.srcAddress, encodedDst },
  );
}

/**
 * Tells Sodax about the sent transaction so it relays it to the hub: Sodax's backend first (`POST /bridge/submit-tx`,
 * which takes the whole relay envelope, unlike swaps), and if that doesn't take it, the client-side relay. Both are
 * idempotent. Runs once per sent transaction and never waits out the cooldown: the funds have already left.
 *
 * A bridge from Sonic is submitted nowhere: its `route` runs every hub call in the Sonic transaction itself, so there is
 * nothing to relay. The page then follows it by Sodax's status and the destination balance.
 */
export async function submitBridge(built: Pick<BuiltBridge, 'chain' | 'relayData'>, srcTxHash: string, srcAddress: string): Promise<SubmitResult> {
  if (built.chain === 'sonic') return { ok: true, via: 'hub' };
  const sodax = await getSodax();
  const srcChainKey = chainKeyOf(built.chain);
  const submitted = await sodax.api.bridge.submitTx({ txHash: srcTxHash, srcChainKey, walletAddress: srcAddress, relayData: built.relayData });
  if (submitted.ok && submitted.value.success) return { ok: true, via: 'backend' };
  if (!submitted.ok) {
    const e = failed(submitted.error);
    if (isSodaxTransportFailure(e.code, e.message)) noteSodaxFailure();
  }
  const packet = await relayTxAndWaitPacket({
    srcTxHash,
    data: built.relayData,
    chainKey: srcChainKey,
    relayerApiEndpoint: sodax.config.relay.relayerApiEndpoint,
    timeout: 180_000,
  });
  return packet.ok ? { ok: true, via: 'relay' } : failed(packet.error);
}

/** `relaying` until Sodax's hub has settled it; `settled` is still one hop short of the recipient. */
export type BridgeStage = 'relaying' | 'settled' | 'failed';

export interface BridgeProgress {
  stage: BridgeStage;
  /** Where the status came from and its raw value; `none`: no answer this round. */
  source: 'backend' | 'relay' | 'none';
  raw: string;
  /** The settlement on Sodax's hub (Sonic). */
  hubTxHash?: string;
  /** Bridges have no solver fill; here so a tracker can read either kind of progress. */
  fillTxHash?: undefined;
  detail?: string;
}

const BACKEND_STAGES: Record<string, BridgeStage> = {
  pending: 'relaying',
  relaying: 'relaying',
  relayed: 'relaying',
  executed: 'settled',
  failed: 'failed',
};

/** Sodax's status in the page's terms. An unknown backend status reads as still relaying. */
export function bridgeProgress(status: DetailedBridgeStatus): BridgeProgress {
  if (status.source === 'relay') return { stage: 'settled', source: 'relay', raw: status.data.status, hubTxHash: status.data.dst_tx_hash };
  // Sodax 2.4.0: a chain behind its MPC relay (Cardano and others) answers with its deposit record, settled once it is
  // minted on the hub. The demo's chains (Base, Stellar) never answer this way.
  if (status.source === 'mpcRelay') {
    const m = status.data;
    return { stage: m.status === 'minted' || m.status === 'swept' ? 'settled' : 'relaying', source: 'relay', raw: m.status, hubTxHash: m.txs.hubMint?.hash };
  }
  const d = status.data;
  return { stage: BACKEND_STAGES[d.status] ?? 'relaying', source: 'backend', raw: d.status, hubTxHash: d.result?.dstIntentTxHash, detail: d.userMessage ?? d.failureReason };
}

/**
 * One status read for a sent bridge, keyed by its source transaction. Polled, so it holds off during the Sodax cooldown
 * and starts one when Sodax can't be reached; "not delivered yet" is an ordinary answer.
 */
export async function bridgeStatus(chain: DemoChain, srcTxHash: string): Promise<BridgeProgress> {
  if (sodaxCooldownLeft() > 0) return { stage: 'relaying', source: 'none', raw: 'paused', detail: sodaxUnavailableMessage() };
  const sodax = await getSodax();
  const r = await sodax.bridge.getDetailedStatus({ srcChainKey: chainKeyOf(chain), srcTxHash });
  if (!r.ok) {
    if (r.error.context?.reason === DETAILED_STATUS_NOT_DELIVERED) noteSodaxAnswered();
    else noteSodaxFailure();
    return { stage: 'relaying', source: 'none', raw: r.error.code };
  }
  // The relay answering says nothing about Sodax's API, so only the API's own answer ends a pause.
  if (r.value.source === 'backend') noteSodaxAnswered();
  return bridgeProgress(r.value);
}
