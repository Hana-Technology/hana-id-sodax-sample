import { describe, expect, it } from 'vitest';
import { formatAmount, formatUsd, parseAmount, parseIntegerAmount, parseStellarAmount, shortAccount, shortHex, toInputText } from '../src/balances/format';

describe('formatAmount', () => {
  it('rounds down to the requested digits and cuts trailing zeros', () => {
    expect(formatAmount(1_234_567_890_000_000_000n, 18, 6)).toBe('1.234567');
    expect(formatAmount(1_500_000n, 6, 2)).toBe('1.5');
    expect(formatAmount(2_000_000n, 6, 2)).toBe('2');
    expect(formatAmount(0n, 7, 4)).toBe('0');
  });
  it('groups thousands', () => {
    expect(formatAmount(1_234_567_0000000n, 7, 2)).toBe('1,234,567');
  });
  it('says a tiny non-zero amount is tiny rather than 0', () => {
    expect(formatAmount(1n, 18, 6)).toBe('<0.000001');
    expect(formatAmount(1n, 7, 4)).toBe('<0.0001');
  });
  it('signs negative amounts (balance changes)', () => {
    expect(formatAmount(-25_000_000n, 7, 4)).toBe('-2.5');
  });
});

describe('parseAmount', () => {
  it('reads plain decimals into smallest units', () => {
    expect(parseAmount('0.002', 18)).toBe(2_000_000_000_000_000n);
    expect(parseAmount('5', 6)).toBe(5_000_000n);
    expect(parseAmount('.5', 7)).toBe(5_000_000n);
    expect(parseAmount(' 1.25 ', 6)).toBe(1_250_000n);
    expect(parseAmount('3.', 7)).toBe(30_000_000n);
  });
  it('refuses anything else, and more digits than the token has', () => {
    for (const bad of ['', '-1', '1e3', '1,5', 'abc', '1.2.3', '0x10']) expect(parseAmount(bad, 18)).toBeNull();
    expect(parseAmount('1.1234567', 6)).toBeNull();
  });
  it('round-trips with toInputText', () => {
    for (const [v, d] of [
      [1_234_567n, 6],
      [10n ** 18n, 18],
      [4_500_000_000_000_000n, 18],
      [0n, 7],
    ] as const) {
      expect(parseAmount(toInputText(v, d), d)).toBe(v);
    }
    expect(toInputText(4_500_000_000_000_000n, 18)).toBe('0.0045');
  });
});

describe('parseIntegerAmount', () => {
  it('reads a node’s whole-number amount string exactly, past 2^53', () => {
    expect(parseIntegerAmount('0')).toBe(0n);
    expect(parseIntegerAmount('15808815')).toBe(15_808_815n);
    expect(parseIntegerAmount('18446744073709551615')).toBe(18_446_744_073_709_551_615n);
  });

  it('refuses anything else', () => {
    for (const bad of ['', '-1', '1.5', '01', ' 1', '1e3', '0x10']) expect(() => parseIntegerAmount(bad)).toThrow(/whole-number/);
  });
});

describe('Stellar amounts', () => {
  it('parses Horizon balance strings in stroops', () => {
    expect(parseStellarAmount('12.3456789')).toBe(123_456_789n);
    expect(parseStellarAmount('0.0000000')).toBe(0n);
    expect(() => parseStellarAmount('nope')).toThrow();
  });
});

describe('formatUsd and short forms', () => {
  it('formats dollars', () => {
    expect(formatUsd(9)).toBe('$9.00');
    expect(formatUsd(1234.567)).toBe('$1,234.57');
    expect(formatUsd(0.004)).toBe('<$0.01');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(Number.NaN)).toBe('–');
  });
  it('shortens addresses', () => {
    expect(shortHex('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe('0x8335…2913');
    expect(shortAccount('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN')).toBe('GA5Z…KZVN');
    expect(shortHex('0x12')).toBe('0x12');
  });
});
