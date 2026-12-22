// The Sodax swap this sample shows: between Base, Arbitrum, Stellar and Sonic, any way round, from the user's Hana wallet on one
// chain to their Hana wallet on the other. Every function here except `sendSwap` is a Sodax read or builds an unsigned
// transaction; `sendSwap` hands a built transaction to Hana's Sodax provider (src/sodax/providers.ts).
//
// The order a page follows (and why):
// 1. quote()                      read-only; needs no wallet
// 2. checkApproval()              an ERC-20 on Base, Arbitrum or Sonic needs an allowance first (Base and Arbitrum:
//                                 Sodax's asset manager there; Sonic: the Intents contract), sometimes after a reset to 0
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
import { checkAgainstSodax, DEMO_TOKENS, isEvmChain, type DemoChain, type DemoToken } from '../tokens';
import { minOutput } from '../swap/limits';
import { approvalMismatch, ownerMismatch } from '../swap/owner';
import { getSodax } from './sodax';
import { askTwice, isSodaxTransportFailure, noteSodaxAnswered, noteSodaxFailure, SODAX_API, SODAX_UNAVAILABLE_CODE, sodaxCooldownLeft, sodaxUnavailableMessage } from './cooldown';

/** How far below the quote the swap may fill (1%). */
export const SLIPPAGE_BPS = 100n;
/** How long a built intent stays valid. */
export const DEADLINE_SECONDS = 10 * 60;

const CHAIN_KEYS = {
  base: ChainKeys.BASE_MAINNET,
  arbitrum: ChainKeys.ARBITRUM_MAINNET,
  stellar: ChainKeys.STELLAR_MAINNET,
  solana: ChainKeys.SOLANA_MAINNET,
  sui: ChainKeys.SUI_MAINNET,
  sonic: ChainKeys.SONIC_MAINNET,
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

/** A solver quote: how much of `pair.to` `amountIn` (smallest units of `pair.from`) buys right now. Read-only. `signal`: not wanted any more. */
export async function quote(pair: SwapPair, amountIn: bigint, signal?: AbortSignal): Promise<QuoteResult> {
  const unavailable = (): SodaxFailure => ({ ok: false, code: SODAX_UNAVAILABLE_CODE, message: sodaxUnavailableMessage() });
  if (sodaxCooldownLeft() > 0) return unavailable();
  const sodax = await getSodax();
  const ask = () =>
    sodax.swaps.getQuote({
      token_src: pair.from.sodaxAddress,
      token_src_blockchain_id: chainKeyOf(pair.from.chain),
      token_dst: pair.to.sodaxAddress,
      token_dst_blockchain_id: chainKeyOf(pair.to.chain),
      amount: amountIn,
      quote_type: 'exact_input',
    });
  const r = await askTwice<Awaited<ReturnType<typeof ask>> | null>(SODAX_API, {
    ask,
    failed: (a) => !!a && !a.ok && isSodaxTransportFailure(String(a.error.detail.code), a.error.detail.message),
    paused: () => null,
    signal,
  });
  if (!r) return unavailable();
  if (!r.ok) {
    const code = String(r.error.detail.code);
    if (isSodaxTransportFailure(code, r.error.detail.message)) {
      noteSodaxFailure();
      return unavailable();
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

/**
 * The intent's fields. No partner fee: none is configured (src/sodax/sodax.ts) and no `extras.partnerFee` is passed, so
 * the quote and the intent are the user's whole amount. The deadline is DEADLINE_SECONDS from now.
 */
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

/** The chains the page swaps and bridges from. */
export type SourceChain = 'base' | 'arbitrum' | 'stellar' | 'sonic';
export const isSourceChain = (chain: DemoChain): chain is SourceChain => chain === 'base' || chain === 'arbitrum' || chain === 'stellar' || chain === 'sonic';

type SourceKey = (typeof CHAIN_KEYS)[SourceChain];

/** `createIntent`'s params for the pair's two chains (exported for tests). Throws for a source the page doesn't swap from. */
export function swapParams(a: SwapArgs, deadline: bigint): CreateIntentParams<SourceKey> {
  const src = a.pair.from.chain;
  if (!isSourceChain(src)) throw new Error(`No swaps from ${src} here`);
  return { srcChainKey: chainKeyOf(src), dstChainKey: chainKeyOf(a.pair.to.chain), ...intentParams(a, deadline) } as CreateIntentParams<SourceKey>;
}

const deadlineFromNow = (now = Date.now()): bigint => BigInt(Math.floor(now / 1000) + DEADLINE_SECONDS);

/**
 * What an ERC-20 input needs before the swap or bridge can be sent. `tx` is the `approve`; `resetTx`, when present,
 * is an `approve(spender, 0)` that must be mined first (a token that refuses to change one non-zero allowance into
 * another, USDT-style). Both are unsigned, for Journear to sign on the source chain.
 */
export type ApprovalResult =
  | { ok: true; needed: false }
  | { ok: true; needed: true; tx: EvmRawTransaction; resetTx?: EvmRawTransaction }
  | SodaxFailure;

/**
 * An ERC-20 input on Base (USDC, EURC), Arbitrum (USDC) or Sonic (wS, USDC, USDT, WETH) needs an allowance before the
 * swap: for Sodax's asset manager on Base or Arbitrum (each chain's own), for the Intents contract on Sonic. Sodax's `isAllowanceValid` checks it (its source part,
 * `isSourceAllowanceValid`, is private in @sodax/sdk 2.4.0) and, when it falls short, `buildApproveTxs` builds the
 * approval: the raw form of `swaps.approve`, which on its own returns one transaction and can't carry the reset to 0.
 * `isAllowanceValid` also checks that both ends can receive (a Stellar trustline, say), so a false can come from that
 * side and the page then offers an approval that isn't strictly needed: still exact, so safe, just one more signature.
 * Gas tokens (ETH, S) and Stellar inputs need none. Nothing here sets a gas limit (Sonic charges for unused gas).
 */
export async function checkApproval(a: SwapArgs): Promise<ApprovalResult> {
  if (a.pair.from.kind !== 'erc20' || !isEvmChain(a.pair.from.chain)) return { ok: true, needed: false };
  const sodax = await getSodax();
  const params = swapParams(a, deadlineFromNow());
  const valid = await sodax.swaps.isAllowanceValid({ params, raw: true });
  if (!valid.ok) return failed(valid.error);
  if (valid.value) return { ok: true, needed: false };
  const txs = await sodax.swaps.buildApproveTxs({ params, raw: true });
  if (!txs.ok) return failed(txs.error);
  // The spender Sodax approves for a swap: the Intents contract on Sonic, the source spoke's own asset manager otherwise.
  const spender = a.pair.from.chain === 'sonic' ? sodax.config.solver.intentsContract : assetManagerOf(sodax, a.pair.from.chain);
  return checkedApproval(approvalFrom(txs.value as { approveTx?: unknown; resetTx?: unknown }), { owner: a.srcAddress, token: a.pair.from.sodaxAddress, spender, amount: a.amountIn });
}

/** Sodax's asset manager on an EVM spoke (Base, Arbitrum): the spender of its swaps' and bridges' approvals. */
export function assetManagerOf(sodax: { config: { getChainConfig(key: string): unknown } }, chain: DemoChain): string {
  if (chain !== 'base' && chain !== 'arbitrum') throw new Error(`No asset manager on ${chain} here`);
  return (sodax.config.getChainConfig(chainKeyOf(chain)) as { addresses: { assetManager: string } }).addresses.assetManager;
}

/**
 * `approval` once its transactions are read back: the approve must be exactly `approve(spender, amount)` on the input
 * token from the user, and a reset `approve(spender, 0)`. Anything else is refused before Journear sees it.
 */
export function checkedApproval(approval: ApprovalResult, expected: { owner: string; token: string; spender: string; amount: bigint }): ApprovalResult {
  if (!approval.ok || !approval.needed) return approval;
  const problem = approvalMismatch(approval.tx, expected) ?? (approval.resetTx ? approvalMismatch(approval.resetTx, { ...expected, amount: 0n }) : null);
  return problem ? { ok: false, code: 'APPROVAL_MISMATCH', message: problem } : approval;
}

/** Sodax's `{ resetTx?, approveTx }` as an ApprovalResult; anything that isn't an unsigned EVM transaction is a failure. */
export function approvalFrom(txs: { approveTx?: unknown; resetTx?: unknown }): ApprovalResult {
  const isTx = (t: unknown): t is EvmRawTransaction => typeof t === 'object' && t !== null && typeof (t as { data?: unknown }).data === 'string';
  if (!isTx(txs.approveTx)) return failed(new Error('Sodax returned no approval transaction'));
  if (txs.resetTx !== undefined && !isTx(txs.resetTx)) return failed(new Error('Sodax returned an unreadable reset transaction'));
  return txs.resetTx ? { ok: true, needed: true, tx: txs.approveTx, resetTx: txs.resetTx } : { ok: true, needed: true, tx: txs.approveTx };
}

/**
 * Sends an approval with the source chain's provider: the reset first when there is one, waiting for it to be mined,
 * then the approve. Call it in the click: the first Journear window opens in that click; the second follows once the
 * reset lands. Resolves with the approve's hash and whether it succeeded.
 */
export async function sendApproval(approval: { tx: EvmRawTransaction; resetTx?: EvmRawTransaction }, wallet: IEvmWalletProvider): Promise<{ hash: string; ok: boolean; resetHash?: string }> {
  const mined = (r: { status?: unknown }) => r.status === 'success' || r.status === '0x1';
  let resetHash: string | undefined;
  if (approval.resetTx) {
    resetHash = await wallet.sendTransaction(approval.resetTx);
    const r = await wallet.waitForTransactionReceipt(resetHash as `0x${string}`);
    if (!mined(r)) return { hash: resetHash, ok: false, resetHash };
  }
  const hash = await wallet.sendTransaction(approval.tx);
  const r = await wallet.waitForTransactionReceipt(hash);
  return { hash, ok: mined(r), ...(resetHash ? { resetHash } : {}) };
}

export interface BuiltSwap {
  chain: DemoChain;
  /** The chain the output is delivered on. */
  dstChain: DemoChain;
  /** The addresses it was built for: it pays from `srcAddress` and delivers to `dstAddress`. */
  srcAddress: string;
  dstAddress: string;
  /**
   * What the source wallet sends: a call to Sodax's asset manager (Base), to the Intents contract (Sonic), or an
   * assembled Soroban transaction (Stellar). Sodax builds it without a gas limit, and it is sent as built.
   */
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
  const deadline = deadlineFromNow();
  const r = await sodax.swaps.createIntent({ params: swapParams(a, deadline), raw: true });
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
  arbitrum: IEvmWalletProvider;
  stellar: SodaxStellarProvider;
  sonic: IEvmWalletProvider;
}

/** The provider that signs on an EVM chain of the page (Base, Arbitrum or Sonic). */
export function evmWallet(chain: DemoChain, wallets: Pick<SwapWallets, 'base' | 'arbitrum' | 'sonic'>): IEvmWalletProvider {
  if (chain === 'base') return wallets.base;
  if (chain === 'arbitrum') return wallets.arbitrum;
  if (chain === 'sonic') return wallets.sonic;
  throw new Error(`No EVM wallet for ${chain}`);
}

/**
 * Sends a built swap or bridge with Hana's Sodax provider for its chain, exactly as Sodax built it (no gas limit added:
 * the SDK fills it from eth_estimateGas, unpadded). Call it in the click handler, before any await: the provider opens
 * Hana's approval window synchronously. Resolves with the source-chain transaction hash.
 */
export function sendSwap(built: Pick<BuiltSwap, 'chain' | 'tx'>, wallets: SwapWallets): Promise<string> {
  return built.chain === 'stellar'
    ? wallets.stellar.signAndSendTransaction(built.tx as StellarRawTransaction)
    : evmWallet(built.chain, wallets).sendTransaction(built.tx as EvmRawTransaction);
}

/**
 * How Sodax got the sent transaction: its backend took it, this page relayed it, or (`hub`) it was sent on Sonic, Sodax's
 * hub, so there was nothing to relay (a swap: the page asked the solver itself; a bridge: nothing to submit at all).
 */
/** How long a Sonic swap's receipt is waited for before the solver is asked (Sonic's blocks take about a second). */
export const SONIC_RECEIPT_TIMEOUT_MS = 120_000;

export type SubmitResult = { ok: true; via: 'backend' | 'relay' | 'hub' } | SodaxFailure;

/**
 * Tells Sodax about the sent transaction so it relays the intent to its hub and asks the solver to fill it. This is
 * what `sodax.swaps.swap()` does after signing: Sodax's backend first (`POST /swaps/submit-tx`), and if that doesn't
 * take it, the client-side relay (`relayTxAndWaitPacket`, then `postExecution`). Both are idempotent.
 *
 * A swap sent on Sonic is already on the hub: there is no packet to relay, so after a backend miss the page waits for
 * the transaction to be mined on Sonic (`waitForTransactionReceipt` on the SDK's hub client; `swaps.spoke.verifyTxHash`
 * answers true at once for an EVM chain in 2.4.0, so it doesn't wait) and, only once it succeeded, asks the solver with
 * that very hash (`postExecution`).
 */
export async function submitToSodax(built: Pick<BuiltSwap, 'chain' | 'intent' | 'relayData'>, srcTxHash: string, srcAddress: string): Promise<SubmitResult> {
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
  if (built.chain === 'sonic') {
    let status: string;
    try {
      const receipt = await sodax.swaps.hubProvider.publicClient.waitForTransactionReceipt({ hash: srcTxHash as `0x${string}`, timeout: SONIC_RECEIPT_TIMEOUT_MS });
      status = receipt.status;
    } catch (e) {
      return failed(e);
    }
    if (status !== 'success') return failed(new Error('The Sonic transaction didn’t succeed, so it wasn’t handed to the solver.'));
    const posted = await sodax.swaps.postExecution({ intent_tx_hash: srcTxHash as `0x${string}` });
    return posted.ok ? { ok: true, via: 'hub' } : failed(posted.error);
  }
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

/**
 * The transaction that delivered the output on the destination chain, once the solver has filled the intent. A swap to
 * Sonic is paid out by the fill itself, on Sonic (Sodax's hub), so that is the delivery.
 */
export async function deliveryTx(dstChain: DemoChain, fillTxHash: string): Promise<string | null> {
  if (dstChain === 'sonic') return fillTxHash;
  const sodax = await getSodax();
  const r = await sodax.swaps.getSolvedIntentPacket({ chainId: chainKeyOf(dstChain), fillTxHash, timeout: 60_000 });
  return r.ok ? r.value.dst_tx_hash : null;
}
