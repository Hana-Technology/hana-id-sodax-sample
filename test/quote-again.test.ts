// A failed price is asked for once more before the page pauses (src/sodax/cooldown.ts `askTwice`). Sodax is a fake.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteSodaxFailure, resetSodaxCooldown, sodaxCooldownLeft } from '../src/sodax/cooldown';
import { getUsdPrices } from '../src/sodax/prices';
import { quote } from '../src/sodax/swap';
import { tokenById } from '../src/sodax/tokens';

const h = vi.hoisted(() => ({ getQuote: vi.fn(), getOracleCandles: vi.fn() }));
vi.mock('../src/sodax/sodax', () => ({ getSodax: async () => ({ swaps: { getQuote: h.getQuote }, backendApi: { getOracleCandles: h.getOracleCandles } }) }));

const pair = { from: tokenById('base:ETH'), to: tokenById('stellar:USDC') };
const good = { ok: true, value: { quoted_amount: 7n } };
const down = { ok: false, error: { detail: { code: 'UNKNOWN', message: 'Failed to fetch' } } };
const refused = { ok: false, error: { detail: { code: -23, message: 'Input amount too low' } } };
const candle = { ok: true, value: { candles: [{ close: '2000' }] } };
const UNAVAILABLE = { ok: false, code: 'SODAX_UNAVAILABLE' };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

let start = 1_800_000_000_000;
beforeEach(() => {
  vi.useFakeTimers({ now: (start += 3_600_000) }); // the price cache doesn't reach into the next test
  resetSodaxCooldown();
  h.getQuote.mockReset().mockResolvedValue(good);
  h.getOracleCandles.mockReset().mockResolvedValue(candle);
});
afterEach(() => void vi.useRealTimers());

describe('a failed quote', () => {
  it('is asked once more after 2 s, with no pause when that works', async () => {
    h.getQuote.mockResolvedValueOnce(down);
    const r = quote(pair, 1n);
    await pass(1_900);
    expect(h.getQuote).toHaveBeenCalledTimes(1);
    expect(sodaxCooldownLeft()).toBe(0);
    await pass(100);
    await expect(r).resolves.toEqual({ ok: true, quotedAmount: 7n });
    expect(sodaxCooldownLeft()).toBe(0);
  });

  it('pauses for 30 s when the second fails too, then is asked once, with no second try', async () => {
    h.getQuote.mockResolvedValue(down);
    const r = quote(pair, 1n);
    await pass(2_000);
    await expect(r).resolves.toMatchObject(UNAVAILABLE);
    expect(sodaxCooldownLeft()).toBe(30_000);
    await expect(quote(pair, 1n)).resolves.toMatchObject(UNAVAILABLE);
    expect(h.getQuote).toHaveBeenCalledTimes(2);
    await pass(30_000);
    await expect(quote(pair, 1n)).resolves.toMatchObject(UNAVAILABLE);
    expect(h.getQuote).toHaveBeenCalledTimes(3);
    expect(sodaxCooldownLeft()).toBe(60_000);
  });

  it('a refusal by Sodax itself is an answer: not asked again', async () => {
    h.getQuote.mockResolvedValue(refused);
    await expect(quote(pair, 1n)).resolves.toMatchObject({ ok: false, code: '-23' });
    expect(h.getQuote).toHaveBeenCalledTimes(1);
  });

  it('not asked again once it isn’t wanted, or once a pause has started', async () => {
    h.getQuote.mockResolvedValue(down);
    const left = new AbortController();
    const first = quote(pair, 1n, left.signal);
    await pass(1_000);
    left.abort();
    await pass(5_000);
    await first;
    expect(h.getQuote).toHaveBeenCalledTimes(1);
    expect(sodaxCooldownLeft()).toBe(0);

    resetSodaxCooldown();
    const second = quote(pair, 1n);
    await pass(1_000);
    noteSodaxFailure();
    await pass(5_000);
    await expect(second).resolves.toMatchObject(UNAVAILABLE);
    expect(h.getQuote).toHaveBeenCalledTimes(2);
  });

  it('another amount soon after gets no second try of its own', async () => {
    h.getQuote.mockResolvedValue(down);
    const left = new AbortController();
    void quote(pair, 1n, left.signal);
    await pass(1_000);
    left.abort();
    await pass(4_000);
    await expect(quote(pair, 2n)).resolves.toMatchObject(UNAVAILABLE);
    expect(h.getQuote).toHaveBeenCalledTimes(2);
    expect(sodaxCooldownLeft()).toBe(30_000);
  });
});

describe('the token prices on the balances', () => {
  it('a failed read is asked once more, and doesn’t pause the quotes', async () => {
    h.getOracleCandles.mockResolvedValueOnce({ ok: false });
    const r = getUsdPrices(['ETH']);
    await pass(1_000);
    expect(sodaxCooldownLeft()).toBe(0);
    await pass(1_000);
    expect((await r).get('ETH')).toBe(2000);
    expect(h.getOracleCandles).toHaveBeenCalledTimes(2);
    expect(sodaxCooldownLeft()).toBe(0);
  });

  it('failing at the same time as a quote: both are asked again, and both work', async () => {
    h.getOracleCandles.mockResolvedValueOnce({ ok: false });
    h.getQuote.mockResolvedValueOnce(down);
    const both = Promise.all([getUsdPrices(['ETH']), quote(pair, 1n)]);
    await pass(2_100);
    expect((await both)[1]).toEqual({ ok: true, quotedAmount: 7n });
    expect(sodaxCooldownLeft()).toBe(0);
  });

  it('pauses when the second fails too', async () => {
    h.getOracleCandles.mockResolvedValue({ ok: false });
    const r = getUsdPrices(['ETH']);
    const failed = expect(r).rejects.toThrow('no prices');
    await pass(2_000);
    await failed;
    expect(h.getOracleCandles).toHaveBeenCalledTimes(2);
    expect(sodaxCooldownLeft()).toBe(30_000);
  });
});
