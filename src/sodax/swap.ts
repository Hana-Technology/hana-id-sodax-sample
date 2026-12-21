// The Sodax swap this sample shows: between Base and Stellar, either way, from the user's Hana wallet on one chain to
// their Hana wallet on the other. Every function here except `sendSwap` is a Sodax read or builds an unsigned
// transaction; `sendSwap` hands a built transaction to Hana's Sodax provider (src/sodax/providers.ts).
//
// The order a page follows (and why):
// 1. quote()                      read-only; needs no wallet
// 2. checkApproval()              an ERC-20 on Base needs an allowance for Sodax's asset manager first
// 3. buildSwap()                  createIntent({ raw: true }): the exact transaction, built BEFORE the click
// 4. sendSwap()                   in the click, synchronously: Hana's approval window opens in that click
// 5. submitToSodax()              hands the sent transaction to Sodax's relay (backend first, client relay fallback)
// 6. swapStatus() / deliveryTx()  polled until the solver has filled it and delivered on the other chain
//
// `sodax.swaps.swap({ raw: false, walletProvider })` does 3–5 in one call, but it awaits allowance checks and
// simulation before it signs, so Hana's window would open outside the click (or need `hana.prepareApproval()`).
import './polyfills';
import type { SodaxStellarProvider } from '@hana-id/sodax';
import {
  ChainKeys,
  encodeAddress,
  relayTxAndWaitPacket,
  SolverIntentStatusCode,
  type CreateIntentParams,
  type EvmRawTransaction,
  type IEvmWalletProvider,
  type Intent,
  type RelayExtraData,
  type StellarRawTransaction,
} from '@sodax/sdk';
import { checkAgainstSodax, DEMO_TOKENS, type DemoChain, type DemoToken } from '../tokens';
import { minOutput } from '../swap/limits';
import { ownerMismatch } from '../swap/owner';
import { getSodax } from './sodax';
import { isSodaxTransportFailure, noteSodaxAnswered, noteSodaxFailure, SODAX_UNAVAILABLE_CODE, sodaxCooldownLeft, sodaxUnavailableMessage } from './cooldown';

/** How far below the quote the swap may fill (1%). */
export const SLIPPAGE_BPS = 100n;
/** How long a built intent stays valid. */
export const DEADLINE_SECONDS = 10 * 60;

const CHAIN_KEYS = {
  base: ChainKeys.BASE_MAINNET,
  stellar: ChainKeys.STELLAR_MAINNET,
  solana: ChainKeys.SOLANA_MAINNET,
  sui: ChainKeys.SUI_MAINNET,
} as const satisfies Record<DemoChain, string>;

/** Sodax's chain key for a demo chain. */
export const chainKeyOf = <C extends DemoChain>(chain: C): (typeof CHAIN_KEYS)[C] => CHAIN_KEYS[chain];

export interface SwapPair {
  from: DemoToken;
  to: DemoToken;
}

/** DEMO_TOKENS checked against the swap-token list packaged in @sodax/sdk: token id → problem. Empty when all match. */
export async function tokenProblems(): Promise<Map<string, string>> {
  const sodax = await getSodax();
  return checkAgainstSodax((t) => sodax.config.findSupportedTokenBySymbol(chainKeyOf(t.chain), t.symbol), DEMO_TOKENS);
}

export type SodaxFailure = { ok: false; code: string; message: string };

/** A `Result`'s error as a SodaxFailure; some SDK methods type it `unknown`. */
export function failed(error: unknown): SodaxFailure {
  const e = (error ?? {}) as { code?: unknown; message?: unknown };
  return { ok: false, code: typeof e.code === 'string' ? e.code : 'UNKNOWN', message: shortMessage(typeof e.message === 'string' ? e.message : String(error)) };
}
export type QuoteResult = { ok: true; quotedAmount: bigint } | SodaxFailure;

/** A solver quote: how much of `pair.to` `amountIn` (smallest units of `pair.from`) buys right now. Read-only. */
export async function quote(pair: SwapPair, amountIn: bigint): Promise<QuoteResult> {
  if (sodaxCooldownLeft() > 0) return { ok: false, code: SODAX_UNAVAILABLE_CODE, message: sodaxUnavailableMessage() };
  const sodax = await getSodax();
  const r = await sodax.swaps.getQuote({
    token_src: pair.from.sodaxAddress,
    token_src_blockchain_id: chainKeyOf(pair.from.chain),
    token_dst: pair.to.sodaxAddress,
    token_dst_blockchain_id: chainKeyOf(pair.to.chain),
    amount: amountIn,
    quote_type: 'exact_input',
  });
  if (!r.ok) {
    const code = String(r.error.detail.code);
    if (isSodaxTransportFailure(code, r.error.detail.message)) {
      noteSodaxFailure();
      return { ok: false, code: SODAX_UNAVAILABLE_CODE, message: sodaxUnavailableMessage() };
    }
    noteSodaxAnswered(); // Sodax considered it and said no: it is reachable.
    return { ok: false, code, message: r.error.detail.message };
  }
  noteSodaxAnswered();
  return { ok: true, quotedAmount: r.value.quoted_amount };
}

export interface SwapArgs {
  pair: SwapPair;
  /** The user's address on the source chain (pays) and on the destination chain (receives). */
  srcAddress: string;
  dstAddress: string;
  amountIn: bigint;
  quoted: bigint;
}

function intentParams(a: SwapArgs, deadline: bigint) {
  return {
    srcAddress: a.srcAddress,
    dstAddress: a.dstAddress,
    inputToken: a.pair.from.sodaxAddress,
    outputToken: a.pair.to.sodaxAddress,
    inputAmount: a.amountIn,
    minOutputAmount: minOutput(a.quoted, SLIPPAGE_BPS),
    deadline,
    allowPartialFill: false,
    solver: '0x0000000000000000000000000000000000000000' as const,
    data: '0x' as const,
  };
}

const baseParams = (a: SwapArgs, deadline: bigint): CreateIntentParams<typeof ChainKeys.BASE_MAINNET> => ({
  srcChainKey: ChainKeys.BASE_MAINNET,
  dstChainKey: ChainKeys.STELLAR_MAINNET,
  ...intentParams(a, deadline),
});

const stellarParams = (a: SwapArgs, deadline: bigint): CreateIntentParams<typeof ChainKeys.STELLAR_MAINNET> => ({
  srcChainKey: ChainKeys.STELLAR_MAINNET,
  dstChainKey: ChainKeys.BASE_MAINNET,
  ...intentParams(a, deadline),
});

export type ApprovalResult = { ok: true; needed: false } | { ok: true; needed: true; tx: EvmRawTransaction } | SodaxFailure;

/**
 * An ERC-20 input (USDC, EURC on Base) needs an allowance for Sodax's asset manager before the swap. Returns the
 * unsigned `approve` transaction when one is needed. ETH and Stellar inputs need none.
 */
export async function checkApproval(a: SwapArgs): Promise<ApprovalResult> {
  if (a.pair.from.kind !== 'erc20') return { ok: true, needed: false };
  const sodax = await getSodax();
  const params = baseParams(a, BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS));
  const valid = await sodax.swaps.isAllowanceValid({ params, raw: true });
  if (!valid.ok) return failed(valid.error);
  if (valid.value) return { ok: true, needed: false };
  const tx = await sodax.swaps.approve({ params, raw: true });
  if (!tx.ok) return failed(tx.error);
  // raw: true on an EVM spoke is the unsigned transaction (a hash only with raw: false).
  if (typeof tx.value !== 'object') return failed(new Error('Sodax returned no approval transaction'));
  return { ok: true, needed: true, tx: tx.value };
}

export interface BuiltSwap {
  chain: DemoChain;
  /** The chain the output is delivered on. */
  dstChain: DemoChain;
  /** The addresses it was built for: it pays from `srcAddress` and delivers to `dstAddress`. */
  srcAddress: string;
  dstAddress: string;
  /** What the source wallet sends: a call to Sodax's asset manager (Base), or an assembled Soroban transaction (Stellar). */
  tx: EvmRawTransaction | StellarRawTransaction;
  intent: Intent;
  intentHash: string;
  relayData: RelayExtraData;
  minOutputAmount: bigint;
  deadline: bigint;
}

export type BuildResult = { ok: true; swap: BuiltSwap } | SodaxFailure;

/**
 * Builds the swap intent WITHOUT signing (`raw: true`): Sodax returns the exact transaction the source wallet has to
 * send. On Stellar it is already simulated, which needs the account to hold the input, and it pins the account's
 * sequence number: rebuild after any other Stellar transaction (a trustline, say).
 */
export async function buildSwap(a: SwapArgs): Promise<BuildResult> {
  const sodax = await getSodax();
  const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS);
  const r =
    a.pair.from.chain === 'base'
      ? await sodax.swaps.createIntent({ params: baseParams(a, deadline), raw: true })
      : await sodax.swaps.createIntent({ params: stellarParams(a, deadline), raw: true });
  if (!r.ok) return failed(r.error);
  const { tx, intent, relayData } = r.value;
  return {
    ok: true,
    swap: {
      chain: a.pair.from.chain,
      dstChain: a.pair.to.chain,
      srcAddress: a.srcAddress,
      dstAddress: a.dstAddress,
      tx: tx as EvmRawTransaction | StellarRawTransaction,
      intent,
      intentHash: sodax.swaps.getIntentHash(intent),
      relayData,
      minOutputAmount: minOutput(a.quoted, SLIPPAGE_BPS),
      deadline,
    },
  };
}

/** Sodax's Stellar simulation errors carry the whole simulation JSON; keep the contract error and drop the rest. */
export function shortMessage(message: string): string {
  const contractError = /Error\(Contract, #\d+\)/.exec(message)?.[0];
  if (contractError) return `Stellar simulation failed: ${contractError} (usually: the account can’t spend that much)`;
  return message.length > 300 ? `${message.slice(0, 300)}…` : message;
}

/**
 * Null when `built` pays from `owner.srcAddress` and delivers to `owner.dstAddress` (the signed-in user's wallets on
 * the two chains), checked on the transaction itself and on the intent Sodax encoded; otherwise why not. Synchronous,
 * so the click handler can call it before `sendSwap`.
 */
export function checkBuiltFor(built: BuiltSwap, owner: { srcAddress: string; dstAddress: string }): string | null {
  let encodedSrc: string;
  let encodedDst: string;
  try {
    encodedSrc = encodeAddress(chainKeyOf(built.chain), owner.srcAddress);
    encodedDst = encodeAddress(chainKeyOf(built.dstChain), owner.dstAddress);
  } catch {
    return 'The signed-in wallet’s addresses couldn’t be checked against the swap.';
  }
  return ownerMismatch(
    { txFrom: built.tx.from, intentSrc: built.intent.srcAddress, intentDst: built.intent.dstAddress },
    { srcAddress: owner.srcAddress, dstAddress: owner.dstAddress, encodedSrc, encodedDst },
  );
}

export interface SwapWallets {
  base: IEvmWalletProvider;
  stellar: SodaxStellarProvider;
}

/**
 * Sends a built swap or bridge with Hana's Sodax provider for its chain. Call it in the click handler, before any await: the
 * provider opens Hana's approval window synchronously. Resolves with the source-chain transaction hash.
 */
export function sendSwap(built: Pick<BuiltSwap, 'chain' | 'tx'>, wallets: SwapWallets): Promise<string> {
  return built.chain === 'base'
    ? wallets.base.sendTransaction(built.tx as EvmRawTransaction)
    : wallets.stellar.signAndSendTransaction(built.tx as StellarRawTransaction);
}

export type SubmitResult = { ok: true; via: 'backend' | 'relay' } | SodaxFailure;

/**
 * Tells Sodax about the sent transaction so it relays the intent to its hub and asks the solver to fill it. This is
 * what `sodax.swaps.swap()` does after signing: Sodax's backend first (`POST /swaps/submit-tx`), and if that doesn't
 * take it, the client-side relay (`relayTxAndWaitPacket`, then `postExecution`). Both are idempotent.
 */
export async function submitToSodax(built: BuiltSwap, srcTxHash: string, srcAddress: string): Promise<SubmitResult> {
  const sodax = await getSodax();
  const srcChainKey = chainKeyOf(built.chain);
  const submitted = await sodax.api.swaps.submitTx({
    txHash: srcTxHash,
    srcChainKey,
    walletAddress: srcAddress,
    intent: built.intent,
    relayData: built.relayData.payload,
  });
  if (submitted.ok && submitted.value.success) return { ok: true, via: 'backend' };
  const packet = await relayTxAndWaitPacket({
    srcTxHash,
    data: built.relayData,
    chainKey: srcChainKey,
    relayerApiEndpoint: sodax.swaps.relayerApiEndpoint,
    timeout: 180_000,
  });
  if (!packet.ok) return failed(packet.error);
  const posted = await sodax.swaps.postExecution({ intent_tx_hash: packet.value.dst_tx_hash as `0x${string}` });
  if (!posted.ok) return failed(posted.error);
  return { ok: true, via: 'relay' };
}

export type SwapStage = 'relaying' | 'on_hub' | 'solving' | 'solved' | 'failed';

export interface SwapProgress {
  stage: SwapStage;
  /** Where the status came from and its raw value, for the curious. */
  source: 'backend' | 'solver' | 'none';
  raw: string;
  /** The intent's transaction on Sodax's hub (Sonic). */
  hubTxHash?: string;
  /** The solver's fill. */
  fillTxHash?: string;
  detail?: string;
}

const BACKEND_STAGES: Record<string, SwapStage> = {
  pending: 'relaying',
  relaying: 'relaying',
  relayed: 'on_hub',
  posting_execution: 'solving',
  posted_execution: 'solving',
  solved: 'solved',
  failed: 'failed',
};

/** One status read for a sent swap (`sodax.swaps.getDetailedStatus`), keyed by its source transaction. Poll it. */
export async function swapStatus(chain: DemoChain, srcTxHash: string): Promise<SwapProgress> {
  const sodax = await getSodax();
  const r = await sodax.swaps.getDetailedStatus({ srcChainKey: chainKeyOf(chain), srcTxHash });
  // LOOKUP_FAILED: usually the relay hasn't delivered the packet to the hub yet.
  if (!r.ok) return { stage: 'relaying', source: 'none', raw: r.error.code };
  if (r.value.source === 'backend') {
    const d = r.value.data;
    return {
      stage: BACKEND_STAGES[d.status] ?? 'relaying',
      source: 'backend',
      raw: d.status,
      hubTxHash: d.result?.dstIntentTxHash,
      fillTxHash: d.result?.fillTxHash,
      detail: d.userMessage ?? d.failureReason,
    };
  }
  const s = r.value.data.status;
  const stage: SwapStage =
    s === SolverIntentStatusCode.SOLVED
      ? 'solved'
      : s === SolverIntentStatusCode.FAILED
        ? 'failed'
        : s === SolverIntentStatusCode.STARTED_NOT_FINISHED
          ? 'solving'
          : 'on_hub';
  return { stage, source: 'solver', raw: SolverIntentStatusCode[s] ?? String(s), hubTxHash: r.value.dstTxHash, fillTxHash: r.value.data.fill_tx_hash };
}

/** The transaction that delivered the output on the destination chain, once the solver has filled the intent. */
export async function deliveryTx(dstChain: DemoChain, fillTxHash: string): Promise<string | null> {
  const sodax = await getSodax();
  const r = await sodax.swaps.getSolvedIntentPacket({ chainId: chainKeyOf(dstChain), fillTxHash, timeout: 60_000 });
  return r.ok ? r.value.dst_tx_hash : null;
}
