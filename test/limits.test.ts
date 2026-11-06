import { describe, expect, it } from 'vitest';
import { amountForUsd, checkCap, GAS_RESERVE, maxAmount, minOutput, TX_CAP_USD, usdValue } from '../src/swap/limits';

const ETH = 18;
const XLM = 7;
const USDC = 6;

describe('usdValue and amountForUsd', () => {
  it('values an amount at a price', () => {
    expect(usdValue(2_000_000_000_000_000n, ETH, 2500)).toBeCloseTo(5);
    expect(usdValue(5_000_000n, USDC, undefined)).toBeUndefined();
  });
  it('finds the amount worth a dollar value, rounded down', () => {
    expect(amountForUsd(9, USDC, 1)).toBe(9_000_000n);
    expect(amountForUsd(9, XLM, 0.15)).toBe(600_000_000n); // 60 XLM
    expect(amountForUsd(9, ETH, 2250)).toBe(4_000_000_000_000_000n); // 0.004 ETH
    expect(amountForUsd(9, ETH, 0)).toBe(0n);
  });
});

describe('maxAmount ("Max $9")', () => {
  it('stops at about $9 when the wallet holds more', () => {
    expect(maxAmount({ spendable: 100_000_000n, decimals: USDC, priceUsd: 1 })).toBe(9_000_000n);
  });
  it('stops at what the wallet can spend when it holds less', () => {
    expect(maxAmount({ spendable: 4_000_000n, decimals: USDC, priceUsd: 1 })).toBe(4_000_000n);
  });
  it('keeps gas back on a gas token', () => {
    const spendable = 1_000_000_000_000_000n; // 0.001 ETH ≈ $2.25
    expect(maxAmount({ spendable, decimals: ETH, priceUsd: 2250, gasReserve: GAS_RESERVE.base })).toBe(spendable - GAS_RESERVE.base);
    expect(maxAmount({ spendable: 1_000_000n, decimals: XLM, priceUsd: 0.15, gasReserve: GAS_RESERVE.stellar })).toBe(0n);
  });
  it('keeps every max under the cap', () => {
    for (const price of [0.000001, 0.15, 1, 1.12, 2250, 95_000]) {
      const v = maxAmount({ spendable: 10n ** 30n, decimals: ETH, priceUsd: price });
      expect(usdValue(v, ETH, price)!).toBeLessThan(TX_CAP_USD);
    }
  });
});

describe('checkCap', () => {
  it('lets amounts under $10 through', () => {
    expect(checkCap(9.5, 9.4)).toEqual({ ok: true });
  });
  it('refuses at or above $10 on either side', () => {
    expect(checkCap(10, 9.9)).toEqual({ ok: false, reason: 'over_cap', usd: 10 });
    expect(checkCap(9.8, 10.2)).toEqual({ ok: false, reason: 'over_cap', usd: 10.2 });
  });
  it('can’t tell without a price', () => {
    expect(checkCap(undefined)).toEqual({ ok: false, reason: 'no_price' });
  });
  it('flags inputs clearly below Sodax’s minimum', () => {
    expect(checkCap(0.5)).toEqual({ ok: false, reason: 'below_min', usd: 0.5 });
    expect(checkCap(1.01)).toEqual({ ok: true });
  });
});

describe('minOutput', () => {
  it('applies slippage in basis points', () => {
    expect(minOutput(10_000n, 100n)).toBe(9_900n);
    expect(minOutput(1n, 100n)).toBe(0n);
  });
});
