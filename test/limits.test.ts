import { describe, expect, it } from 'vitest';
import type { MainnetDemo } from '@hana-id/web';
import {
  amountAfterRefusal,
  amountForUsd,
  amountUnderCap,
  checkCap,
  checkHanaCap,
  DEFAULT_TX_CAP_USD,
  GAS_RESERVE,
  hanaFeeMicros,
  hanaMaxAmount,
  hanaPricing,
  hanaValueMicros,
  maxAmount,
  minOutput,
  PRICE_MARGIN_BPS,
  usdValue,
} from '../src/swap/limits';
import { tokenById } from '../src/tokens';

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
      expect(usdValue(v, ETH, price)!).toBeLessThan(DEFAULT_TX_CAP_USD);
    }
  });
});

describe('checkCap', () => {
  it('lets amounts up to the cap through', () => {
    expect(checkCap(9.5, 9.4)).toEqual({ ok: true });
    expect(checkCap(9.99, 9.9)).toEqual({ ok: true }); // Journear's cap is "at most $9.99"
  });
  it('refuses above the cap on either side', () => {
    expect(checkCap(10, 9.9)).toEqual({ ok: false, reason: 'over_cap', usd: 10 });
    expect(checkCap(9.8, 10.2)).toEqual({ ok: false, reason: 'over_cap', usd: 10.2 });
  });
  it('uses the cap Journear states (hana.mainnetDemo.txCapUsd)', () => {
    expect(checkCap(6, 5.9, 5)).toEqual({ ok: false, reason: 'over_cap', usd: 6 });
    expect(checkCap(4, 3.9, 5)).toEqual({ ok: true });
  });
  it('can’t tell without a price', () => {
    expect(checkCap(undefined)).toEqual({ ok: false, reason: 'no_price' });
  });
  it('flags inputs clearly below Sodax’s minimum', () => {
    expect(checkCap(0.5)).toEqual({ ok: false, reason: 'below_min', usd: 0.5 });
    expect(checkCap(1.01)).toEqual({ ok: true });
  });
});

describe('amountUnderCap (after a mainnet_demo_over_cap refusal)', () => {
  it('scales the amount by Journear’s value and cap, with a margin for the fee', () => {
    // 0.0036 ETH that Hana valued at $28.80 against a $9.99 cap: ×(9.99/28.8)×0.9 ≈ 0.312
    const amount = 3_600_000_000_000_000n;
    const next = amountUnderCap(amount, 28.8, 9.99);
    expect(next).toBe((amount * 312_187n) / 1_000_000n);
    // At Hana's own valuation the new amount sits under the cap with room to spare.
    expect((Number(next) / Number(amount)) * 28.8).toBeLessThan(9.99 * 0.91);
  });
  it('never grows the amount, and gives up on nonsense', () => {
    expect(amountUnderCap(1_000n, 5, 9.99)).toBe(1_000n);
    expect(amountUnderCap(1_000n, 0, 9.99)).toBe(0n);
    expect(amountUnderCap(1_000n, 12, 0)).toBe(0n);
    expect(amountUnderCap(0n, 12, 9.99)).toBe(0n);
  });
});

const PRICES: NonNullable<MainnetDemo['prices']> = {
  source: 'live',
  atMs: 1_780_000_000_000,
  assets: {
    ETH: { usd: '2251.7985', usdMicros: '2251798500', source: 'live' },
    XLM: { usd: '0.315', usdMicros: '315000', source: 'live' },
    USDC: { usd: '1.05', usdMicros: '1050000', source: 'live' },
    EURC: { usd: '1.2285', usdMicros: '1228500', source: 'live' },
  },
};
const DEMO: MainnetDemo = {
  evmChains: [8453],
  stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015',
  txCapUsdMicros: '9990000',
  txCapUsd: '9.99',
  pricesReviewedAt: '2026-11-06',
  pricesValidUntilMs: 1_790_000_000_000,
  prices: PRICES,
};
const LOTS = 10n ** 30n;

describe('hanaPricing', () => {
  // The preview SDK in vendor/next/ says 0.9.0, and the vault sends SOL and SUI prices only to 0.10.0 or later: with
  // none, a Solana or Sui source has no Journear pricing, so "Max" and the cap check use Sodax's price.
  it('is null for a Solana or Sui token without SOL or SUI in the prices (an SDK below 0.10.0)', () => {
    expect(PRICES.assets).not.toHaveProperty('SOL');
    expect(PRICES.assets).not.toHaveProperty('SUI');
    for (const id of ['solana:SOL', 'solana:USDC', 'sui:SUI', 'sui:USDC']) expect(hanaPricing(DEMO, tokenById(id)), id).toBeNull();
  });

  it('prices a Solana or Sui token once SOL and SUI arrive (0.10.0)', () => {
    const assets = { ...PRICES.assets, SOL: { usd: '200', usdMicros: '200000000', source: 'live' }, SUI: { usd: '3', usdMicros: '3000000', source: 'live' } };
    const demo = { ...DEMO, prices: { ...PRICES, assets } } as typeof DEMO;
    expect(hanaPricing(demo, tokenById('solana:USDC'))).toMatchObject({ decimals: 6, feeDecimals: 9, feePriceMicros: 200_000_000n, maxFee: GAS_RESERVE.solana });
    expect(hanaPricing(demo, tokenById('sui:SUI'))).toMatchObject({ decimals: 9, priceMicros: 3_000_000n, maxFee: GAS_RESERVE.sui });
  });

  it('is null when the vault sends no prices', () => {
    expect(hanaPricing({ ...DEMO, prices: null }, tokenById('base:ETH'))).toBeNull();
  });
  it('reads the token’s price and the chain’s native price for the fee', () => {
    const p = hanaPricing(DEMO, tokenById('stellar:USDC'))!;
    expect(p).toMatchObject({ decimals: 7, priceMicros: 1_050_000n, source: 'live', maxFee: GAS_RESERVE.stellar, feeDecimals: 7, feePriceMicros: 315_000n, capMicros: 9_990_000n });
  });
});

describe('hanaFeeMicros and hanaValueMicros', () => {
  it('counts the amount plus the fee in the native asset, rounded up', () => {
    const p = hanaPricing(DEMO, tokenById('base:USDC'))!;
    // 0.00005 ETH at $2,251.7985 = $0.11258…, rounded up to the micro.
    expect(hanaFeeMicros(p)).toBe(112_590n);
    expect(hanaValueMicros(1_000_000n, p)).toBe(1_050_000n + 112_590n);
  });
});

describe('hanaMaxAmount ("Max", from Journear’s prices)', () => {
  it('stays under the cap at Journear’s prices, fee included, for every asset', () => {
    for (const id of ['base:ETH', 'base:USDC', 'base:EURC', 'stellar:XLM', 'stellar:USDC', 'stellar:EURC']) {
      const p = hanaPricing(DEMO, tokenById(id))!;
      const max = hanaMaxAmount({ pricing: p, spendable: LOTS });
      expect(max).toBeGreaterThan(0n);
      expect(hanaValueMicros(max, p)).toBeLessThanOrEqual(p.capMicros);
    }
  });
  it('still fits when Journear’s prices rise by the margin before the click', () => {
    const p = hanaPricing(DEMO, tokenById('base:ETH'))!;
    const max = hanaMaxAmount({ pricing: p, spendable: LOTS });
    const up = { ...p, priceMicros: (p.priceMicros * (10_000n + PRICE_MARGIN_BPS)) / 10_000n, feePriceMicros: (p.feePriceMicros * (10_000n + PRICE_MARGIN_BPS)) / 10_000n };
    expect(hanaValueMicros(max, up)).toBeLessThanOrEqual(p.capMicros);
  });
  it('comes close to the cap without a margin', () => {
    const p = hanaPricing(DEMO, tokenById('base:USDC'))!;
    const max = hanaMaxAmount({ pricing: p, spendable: LOTS, marginBps: 0n });
    expect(p.capMicros - hanaValueMicros(max, p)).toBeLessThanOrEqual(2n); // rounding only
  });
  it('stops at what the wallet can spend after gas', () => {
    const p = hanaPricing(DEMO, tokenById('base:ETH'))!;
    expect(hanaMaxAmount({ pricing: p, spendable: 1_000_000_000_000_000n, gasReserve: GAS_RESERVE.base })).toBe(1_000_000_000_000_000n - GAS_RESERVE.base);
    expect(hanaMaxAmount({ pricing: p, spendable: 1n, gasReserve: GAS_RESERVE.base })).toBe(0n);
  });
  it('gives 0 when the fee alone takes the cap', () => {
    const p = hanaPricing({ ...DEMO, txCapUsdMicros: '50000' }, tokenById('base:USDC'))!;
    expect(hanaMaxAmount({ pricing: p, spendable: LOTS })).toBe(0n);
  });
  it('is a smaller ETH amount than the $9 of an oracle price below Journear’s', () => {
    const p = hanaPricing({ ...DEMO, prices: { ...PRICES, assets: { ...PRICES.assets, ETH: { usd: '8000', usdMicros: '8000000000', source: 'fixed' } } } }, tokenById('base:ETH'))!;
    const hanaMax = hanaMaxAmount({ pricing: p, spendable: LOTS });
    expect(hanaMax).toBeLessThan(maxAmount({ spendable: LOTS, decimals: ETH, priceUsd: 2250 }));
  });
});

describe('checkHanaCap', () => {
  const p = hanaPricing(DEMO, tokenById('base:ETH'))!;
  it('passes the Max and refuses more', () => {
    const max = hanaMaxAmount({ pricing: p, spendable: LOTS });
    expect(checkHanaCap(max, p, 5)).toEqual({ ok: true });
    const r = checkHanaCap(max * 2n, p, 5);
    expect(r).toMatchObject({ ok: false, reason: 'over_cap' });
    if (r.ok === false && r.reason === 'over_cap') expect(r.usd).toBeGreaterThan(9.99);
  });
  it('still flags inputs clearly below Sodax’s minimum', () => {
    expect(checkHanaCap(1_000n, p, 0.5)).toEqual({ ok: false, reason: 'below_min', usd: 0.5 });
  });
  it('needs no Sodax price', () => {
    expect(checkHanaCap(1_000_000_000_000_000n, p, undefined)).toEqual({ ok: true });
  });
});

describe('amountAfterRefusal', () => {
  const amount = 3_600_000_000_000_000n;
  it('offers Journear’s own max when it is smaller', () => {
    expect(amountAfterRefusal({ amount, hanaUsd: 28.8, capUsd: 9.99, hanaMax: amount / 3n })).toBe(amount / 3n);
  });
  it('falls back to scaling by Journear’s value otherwise (no prices, or the max doesn’t help)', () => {
    const scaled = amountUnderCap(amount, 28.8, 9.99);
    expect(amountAfterRefusal({ amount, hanaUsd: 28.8, capUsd: 9.99, hanaMax: null })).toBe(scaled);
    expect(amountAfterRefusal({ amount, hanaUsd: 28.8, capUsd: 9.99, hanaMax: amount })).toBe(scaled);
  });
});

describe('minOutput', () => {
  it('applies slippage in basis points', () => {
    expect(minOutput(10_000n, 100n)).toBe(9_900n);
    expect(minOutput(1n, 100n)).toBe(0n);
  });
});

describe('GAS_RESERVE on Solana and Sui', () => {
  it('keeps 0.002 SOL and 0.05 SUI back', () => {
    expect(GAS_RESERVE.solana).toBe(2_000_000n);
    expect(GAS_RESERVE.sui).toBe(50_000_000n);
  });

  it('covers a Solana signature fee many times over, and stays worth cents at Journear’s price ceilings', () => {
    expect(GAS_RESERVE.solana >= 100n * 5_000n).toBe(true);
    // At the demo's ceilings (SOL $300, SUI $3): $0.60 and $0.15, well under the $9.99 cap.
    expect(usdValue(GAS_RESERVE.solana, 9, 300)).toBeCloseTo(0.6);
    expect(usdValue(GAS_RESERVE.sui, 9, 3)).toBeCloseTo(0.15);
  });

  it('is kept back by "Max" from SOL and SUI', () => {
    expect(maxAmount({ spendable: 1_000_000_000n, decimals: 9, priceUsd: 200, gasReserve: GAS_RESERVE.solana })).toBe(amountForUsd(9, 9, 200));
    expect(maxAmount({ spendable: 30_000_000n, decimals: 9, priceUsd: 2, gasReserve: GAS_RESERVE.sui })).toBe(0n);
    expect(maxAmount({ spendable: 1_050_000_000n, decimals: 9, priceUsd: 2, gasReserve: GAS_RESERVE.sui })).toBe(1_000_000_000n);
  });
});
