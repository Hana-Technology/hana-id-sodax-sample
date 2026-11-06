// The demo's money limits, in one place. Pure, so it is unit-tested.
//
// - Hana's sandbox "mainnet demo" exception signs a transaction only below $10 (Hana's cap, enforced by Hana).
//   The page stops at the same line so the user isn't sent to an approval Hana will refuse, and its "max" helper
//   aims at $9 to leave room for price moves between the quote and the signature.
// - Sodax's solver refuses inputs worth less than about $1 ("Input amount too low", code -23). Sodax publishes no
//   minimum, so the page uses $1.05 as a hint and lets the quote decide.
// - The wallet warning: the exception is for small amounts, so a wallet holding more than $10 is flagged.
import { toNumber } from '../balances/format';

export const TX_CAP_USD = 10;
export const MAX_HELPER_USD = 9;
export const WALLET_WARN_USD = 10;
export const SODAX_MIN_USD_HINT = 1.05;
/** Sodax's solver error code for an input below its minimum. */
export const SODAX_TOO_LOW_CODE = '-23';

/** Gas kept back by the max helper: ample for an approval and a swap on Base, a Soroban call on Stellar. */
export const GAS_RESERVE: Record<'base' | 'stellar', bigint> = {
  base: 50_000_000_000_000n, // 0.00005 ETH
  stellar: 5_000_000n, // 0.5 XLM, on top of the account's locked reserve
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

export type CapCheck =
  | { ok: true }
  | { ok: false; reason: 'no_price' }
  | { ok: false; reason: 'over_cap'; usd: number }
  | { ok: false; reason: 'below_min'; usd: number };

/**
 * Whether a swap of `amount` may be sent: under Hana's $10 cap on both the input and the quoted output (whichever
 * is valued higher), and not obviously below Sodax's minimum. Without a price the page can't tell, so it says so.
 */
export function checkCap(inputUsd: number | undefined, outputUsd?: number): CapCheck {
  if (inputUsd === undefined) return { ok: false, reason: 'no_price' };
  const usd = Math.max(inputUsd, outputUsd ?? 0);
  if (usd >= TX_CAP_USD) return { ok: false, reason: 'over_cap', usd };
  if (inputUsd < SODAX_MIN_USD_HINT * 0.95) return { ok: false, reason: 'below_min', usd: inputUsd };
  return { ok: true };
}

/** Applies slippage (basis points) to a quoted output: the minimum the intent accepts. */
export function minOutput(quoted: bigint, slippageBps: bigint): bigint {
  return (quoted * (10_000n - slippageBps)) / 10_000n;
}
