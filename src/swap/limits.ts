// The demo's money limits, in one place. Pure, so it is unit-tested.
//
// - Hana's sandbox "mainnet demo" signs a transaction only up to its cap, fee included: `hana.mainnetDemo.txCapUsd`
//   ("9.99"), enforced by Hana. With `hana.mainnetDemo.prices` the page values a swap exactly as Hana does (the deposit
//   plus the transaction's maximum fee in the native asset, partner guide section 12), checks it before the click, and
//   aims "Max" just under the cap with a margin for prices moving between the read and the click.
// - `prices` is null with a vault older than this SDK: then the page checks with Sodax's oracle, aims "Max" at $9, and
//   after a refusal (`mainnet_demo_over_cap`, with Hana's value) `amountUnderCap` scales the amount by Hana's numbers.
// - Sodax's solver refuses inputs worth less than about $1 ("Input amount too low", code -23). Sodax publishes no
//   minimum, so the page uses $1.05 as a hint and lets the quote decide.
// - The wallet warning: the demo is for small amounts, so a wallet holding more than $10 is flagged.
import type { MainnetDemo } from '@hana-id/web';
import type { BridgeLimit } from '@sodax/sdk';
import { toNumber } from '../balances/format';
import { gasToken, type DemoChain, type DemoToken } from '../tokens';

/** The cap when Hana hasn't said (the demo off, or not known yet): the partner guide's "$9.99 per transaction". */
export const DEFAULT_TX_CAP_USD = 9.99;
export const MAX_HELPER_USD = 9;
export const WALLET_WARN_USD = 10;
export const SODAX_MIN_USD_HINT = 1.05;
/** Sodax's solver error code for an input below its minimum. */
export const SODAX_TOO_LOW_CODE = '-23';

/**
 * Gas kept back by the max helper, and the most the page assumes a transaction's fee can cost when it values one the
 * way Hana does: ample for an approval and a swap on Base or Arbitrum, a Soroban call on Stellar, a Sodax deposit on Solana or Sui.
 * The SDK fills gas and fees when it sends, so the exact fee isn't known before the click.
 *
 * - Arbitrum: 0.00005 ETH, as Base: Arbitrum's fees (its L2 gas plus the L1 data part) for an approval or a Sodax
 *   deposit are a small fraction of it.
 * - Solana: 0.002 SOL covers the 5,000-lamport signature fee and a priority fee many times over. A wallet's SOL also
 *   can't drop below the rent-exempt minimum (0.00089088 SOL) without going to 0, and the readers take that off
 *   first (src/balances/solana.ts `spendableSol`), so this reserve is for the fee alone.
 * - Sui: 0.05 SUI, a gas budget well above what a Sodax deposit (one programmable transaction) costs on mainnet.
 * - Sonic: 2 S (about $0.05), far above an approval or a Sodax call on Sonic, including the first `route` that creates
 *   the user's router wallet (about 470,000 gas). Nothing pads the gas limit itself: Sonic charges 10% of unused gas.
 */
export const GAS_RESERVE: Record<DemoChain, bigint> = {
  base: 50_000_000_000_000n, // 0.00005 ETH
  arbitrum: 50_000_000_000_000n, // 0.00005 ETH
  stellar: 5_000_000n, // 0.5 XLM, on top of the account's locked reserve
  solana: 2_000_000n, // 0.002 SOL (lamports)
  sui: 50_000_000n, // 0.05 SUI (MIST)
  sonic: 2_000_000_000_000_000_000n, // 2 S
};

export function usdValue(amount: bigint, decimals: number, priceUsd: number | undefined): number | undefined {
  return priceUsd === undefined ? undefined : toNumber(amount, decimals) * priceUsd;
}

/** The amount (smallest units) worth `usd` at `priceUsd`, rounded down. */
export function amountForUsd(usd: number, decimals: number, priceUsd: number): bigint {
  if (!(priceUsd > 0)) return 0n;
  const whole = usd / priceUsd;
  // Through a fixed 12-digit string to avoid float noise in the last places, then truncate to the token's decimals.
  const [w = '0', f = ''] = whole.toFixed(12).split('.');
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt(f.slice(0, decimals).padEnd(decimals, '0') || '0');
}

export interface MaxArgs {
  /** What the wallet can spend of the token (for gas tokens: already net of locked reserves). */
  spendable: bigint;
  decimals: number;
  priceUsd: number;
  /** Gas to keep back when the token is the chain's gas token. */
  gasReserve?: bigint;
  targetUsd?: number;
}

/** "Max $9": the most the user can send that stays at about $9, within what the wallet can spend after gas. */
export function maxAmount({ spendable, decimals, priceUsd, gasReserve = 0n, targetUsd = MAX_HELPER_USD }: MaxArgs): bigint {
  const afterGas = spendable - gasReserve;
  const cap = amountForUsd(targetUsd, decimals, priceUsd);
  const v = afterGas < cap ? afterGas : cap;
  return v > 0n ? v : 0n;
}

/** The margin "Max" leaves for Hana's live prices moving between the read and the click: 2%. */
export const PRICE_MARGIN_BPS = 200n;

/** What's needed to value a request as Hana does. Token amounts in smallest units, prices in USD micros per whole unit. */
export interface HanaPricing {
  decimals: number;
  priceMicros: bigint;
  /** "live" or "fixed", for this asset. */
  source: 'live' | 'fixed';
  /** The most the fee can be, in the chain's native asset (GAS_RESERVE). */
  maxFee: bigint;
  feeDecimals: number;
  feePriceMicros: bigint;
  capMicros: bigint;
}

/** Hana's numbers for sending `token` (`hana.mainnetDemo.prices`), or null when Hana doesn't give them. */
export function hanaPricing(demo: MainnetDemo, token: DemoToken): HanaPricing | null {
  if (!demo.prices) return null;
  const assets = demo.prices.assets as Record<string, { usdMicros: string; source: 'live' | 'fixed' } | undefined>;
  const native = gasToken(token.chain);
  // By price symbol: wS is valued at S, WETH on Sonic at ETH (Journear's demo has no price of their own).
  const own = assets[token.priceSymbol];
  const fee = assets[native.priceSymbol];
  if (!own || !fee) return null;
  return {
    decimals: token.decimals,
    priceMicros: BigInt(own.usdMicros),
    source: own.source,
    maxFee: GAS_RESERVE[token.chain],
    feeDecimals: native.decimals,
    feePriceMicros: BigInt(fee.usdMicros),
    capMicros: BigInt(demo.txCapUsdMicros),
  };
}

const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

/** The most the fee can cost at Hana's price, in USD micros, rounded up. */
export function hanaFeeMicros(p: HanaPricing): bigint {
  return ceilDiv(p.maxFee * p.feePriceMicros, 10n ** BigInt(p.feeDecimals));
}

/** What Hana counts for sending `amount`, in USD micros, rounded up: the amount plus the transaction's maximum fee. */
export function hanaValueMicros(amount: bigint, p: HanaPricing): bigint {
  return ceilDiv(amount * p.priceMicros, 10n ** BigInt(p.decimals)) + hanaFeeMicros(p);
}

/**
 * The page's "Max" with Hana's prices: the most Hana's cap lets through, fee included, at Hana's prices raised by
 * `marginBps`, within what the wallet can spend after gas. Rounded down; 0n when the fee alone takes the cap.
 */
export function hanaMaxAmount({
  pricing: p,
  spendable,
  gasReserve = 0n,
  marginBps = PRICE_MARGIN_BPS,
}: {
  pricing: HanaPricing;
  spendable: bigint;
  gasReserve?: bigint;
  marginBps?: bigint;
}): bigint {
  const raise = (micros: bigint) => ceilDiv(micros * (10_000n + marginBps), 10_000n);
  const feeMicros = ceilDiv(p.maxFee * raise(p.feePriceMicros), 10n ** BigInt(p.feeDecimals));
  const budget = p.capMicros - feeMicros;
  if (budget <= 0n) return 0n;
  const atCap = (budget * 10n ** BigInt(p.decimals)) / raise(p.priceMicros);
  const afterGas = spendable - gasReserve;
  const v = afterGas < atCap ? afterGas : atCap;
  return v > 0n ? v : 0n;
}

export type CapCheck =
  | { ok: true }
  | { ok: false; reason: 'no_price' }
  | { ok: false; reason: 'over_cap'; usd: number }
  | { ok: false; reason: 'below_min'; usd: number };

/**
 * Whether a swap of `amount` may be sent: at most Hana's cap (`capUsd`, from `hana.mainnetDemo.txCapUsd`) on both the
 * input and the quoted output (whichever is valued higher), and not obviously below Sodax's minimum. Without a price
 * the page can't tell, so it says so.
 */
export function checkCap(inputUsd: number | undefined, outputUsd?: number, capUsd: number = DEFAULT_TX_CAP_USD): CapCheck {
  if (inputUsd === undefined) return { ok: false, reason: 'no_price' };
  const usd = Math.max(inputUsd, outputUsd ?? 0);
  if (usd > capUsd) return { ok: false, reason: 'over_cap', usd };
  if (inputUsd < SODAX_MIN_USD_HINT * 0.95) return { ok: false, reason: 'below_min', usd: inputUsd };
  return { ok: true };
}

/** As Hana will check it: `amount` plus its maximum fee, at Hana's prices, against Hana's cap (and Sodax's minimum). */
export function checkHanaCap(amount: bigint, p: HanaPricing, inputUsd: number | undefined): CapCheck {
  const micros = hanaValueMicros(amount, p);
  if (micros > p.capMicros) return { ok: false, reason: 'over_cap', usd: Number(micros) / 1e6 };
  if (inputUsd !== undefined && inputUsd < SODAX_MIN_USD_HINT * 0.95) return { ok: false, reason: 'below_min', usd: inputUsd };
  return { ok: true };
}

/**
 * After Hana refused `amount` as over its cap (`mainnet_demo_over_cap`: Hana valued it at `hanaUsd`, the cap is
 * `capUsd`): the same amount scaled by Hana's own valuation, with `margin` to spare for the fee and rounding, which
 * Hana counts too. Rounded down; 0n when nothing sensible fits.
 */
export function amountUnderCap(amount: bigint, hanaUsd: number, capUsd: number, margin = 0.9): bigint {
  if (!(hanaUsd > 0) || !(capUsd > 0) || amount <= 0n) return 0n;
  const ratio = Math.min(1, (capUsd / hanaUsd) * margin);
  const ppm = BigInt(Math.floor(ratio * 1_000_000));
  return (amount * ppm) / 1_000_000n;
}

/**
 * The amount to offer after a `mainnet_demo_over_cap` refusal: Hana's own max for this asset (`hanaMax`, from its
 * prices) when that is smaller, else `amountUnderCap`, the scaling by Hana's value. 0n when nothing sensible fits.
 */
export function amountAfterRefusal({ amount, hanaUsd, capUsd, hanaMax }: { amount: bigint; hanaUsd: number; capUsd: number; hanaMax: bigint | null }): bigint {
  if (hanaMax !== null && hanaMax > 0n && hanaMax < amount) return hanaMax;
  return amountUnderCap(amount, hanaUsd, capUsd);
}

/** Applies slippage (basis points) to a quoted output: the minimum the intent accepts. */
export function minOutput(quoted: bigint, slippageBps: bigint): bigint {
  return (quoted * (10_000n - slippageBps)) / 10_000n;
}

/**
 * What a bridge delivers for `amount`: strictly 1:1 after the decimals change, the way Sodax's bridge computes it (it
 * goes through 18 decimals on the hub, so 7 → 6 decimals rounds down).
 */
export function bridgeOutput(amount: bigint, fromDecimals: number, toDecimals: number): bigint {
  return (amount * 10n ** BigInt(toDecimals)) / 10n ** BigInt(fromDecimals);
}

/** Sodax's bridge limit expressed in a token's own decimals, rounded down; 0n when it is used up (or below zero). */
export function limitInToken(limit: BridgeLimit, tokenDecimals: number): bigint {
  if (limit.amount <= 0n) return 0n;
  return (limit.amount * 10n ** BigInt(tokenDecimals)) / 10n ** BigInt(limit.decimals);
}

/** Whether `amount` (smallest units at `tokenDecimals`) fits under Sodax's limit, compared at `limit.decimals`. */
export function withinBridgeLimit(amount: bigint, tokenDecimals: number, limit: BridgeLimit): boolean {
  // Cross-multiplied, so neither side loses digits to rounding.
  return amount * 10n ** BigInt(limit.decimals) <= limit.amount * 10n ** BigInt(tokenDecimals);
}
