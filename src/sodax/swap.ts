// The Sodax flow this sample shows: swap native ETH on Base for XLM on Stellar, from the user's Hana EVM wallet to the
// user's Hana Stellar wallet. Quote and intent building are Sodax reads (no wallet). Signing is Hana's: see
// src/sodax/providers.ts and the Sodax page.
import './polyfills';
import { ChainKeys, type EvmRawTransaction, type Intent } from '@sodax/sdk';
import { getSodax } from './sodax';

export const SWAP_FROM = { chainKey: ChainKeys.BASE_MAINNET, symbol: 'ETH', chainName: 'Base' } as const;
export const SWAP_TO = { chainKey: ChainKeys.STELLAR_MAINNET, symbol: 'XLM', chainName: 'Stellar' } as const;
/** How far below the quote the swap may fill (1%). */
export const SLIPPAGE_BPS = 100n;

export interface SwapTokens {
  input: { address: string; decimals: number; symbol: string };
  output: { address: string; decimals: number; symbol: string };
}

export async function swapTokens(): Promise<SwapTokens> {
  const sodax = await getSodax();
  const input = sodax.config.findSupportedTokenBySymbol(SWAP_FROM.chainKey, SWAP_FROM.symbol);
  const output = sodax.config.findSupportedTokenBySymbol(SWAP_TO.chainKey, SWAP_TO.symbol);
  if (!input || !output) throw new Error('Sodax no longer lists ETH on Base or XLM on Stellar');
  return { input, output };
}

export type QuoteResult = { ok: true; quotedAmount: bigint } | { ok: false; code: string; message: string };

/** A solver quote: how much XLM `amountIn` (wei) would buy right now. Read-only. */
export async function quote(amountIn: bigint): Promise<QuoteResult> {
  const sodax = await getSodax();
  const { input, output } = await swapTokens();
  const result = await sodax.swaps.getQuote({
    token_src: input.address,
    token_src_blockchain_id: SWAP_FROM.chainKey,
    token_dst: output.address,
    token_dst_blockchain_id: SWAP_TO.chainKey,
    amount: amountIn,
    quote_type: 'exact_input',
  });
  if (!result.ok) return { ok: false, code: String(result.error.detail.code), message: result.error.detail.message };
  return { ok: true, quotedAmount: result.value.quoted_amount };
}

export function minOutput(quoted: bigint): bigint {
  return (quoted * (10_000n - SLIPPAGE_BPS)) / 10_000n;
}

export interface BuiltSwap {
  tx: EvmRawTransaction; // what the user's EVM wallet must send on Base: Sodax's asset manager call
  intent: Intent;
  minOutputAmount: bigint;
  deadline: bigint;
}

export type BuildResult = { ok: true; swap: BuiltSwap } | { ok: false; code: string; message: string };

/**
 * Builds the swap intent for these Hana addresses WITHOUT signing (`raw: true`): Sodax returns the exact transaction the
 * EVM wallet has to send. Building it before the click is what lets the click open Hana's popup at once.
 */
export async function buildSwap(args: { evmAddress: string; stellarAddress: string; amountIn: bigint; quoted: bigint }): Promise<BuildResult> {
  const sodax = await getSodax();
  const { input, output } = await swapTokens();
  const minOutputAmount = minOutput(args.quoted);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 10 * 60);
  const result = await sodax.swaps.createIntent({
    params: {
      srcChainKey: SWAP_FROM.chainKey,
      dstChainKey: SWAP_TO.chainKey,
      srcAddress: args.evmAddress as `0x${string}`,
      dstAddress: args.stellarAddress,
      inputToken: input.address,
      outputToken: output.address,
      inputAmount: args.amountIn,
      minOutputAmount,
      deadline,
      allowPartialFill: false,
      solver: '0x0000000000000000000000000000000000000000',
      data: '0x',
    },
    raw: true,
  });
  if (!result.ok) return { ok: false, code: result.error.code, message: result.error.message };
  return { ok: true, swap: { tx: result.value.tx as EvmRawTransaction, intent: result.value.intent, minOutputAmount, deadline } };
}
