// USD prices from Sodax's own oracle (`sodax.backendApi.getOracleCandles`): the close of the latest one-minute candle,
// which Sodax caches for about 10 seconds. Good for showing approximate values and for the demo's $10 cap check;
// the amount a swap actually returns is the solver's quote.
import './polyfills';
import { getSodax } from './sodax';

export type Prices = Map<string, number>;

const CACHE_MS = 30_000;
let cached: { at: number; symbols: string; prices: Prices } | null = null;

export async function getUsdPrices(symbols: readonly string[]): Promise<Prices> {
  const key = [...symbols].sort().join(',');
  if (cached && cached.symbols === key && Date.now() - cached.at < CACHE_MS) return cached.prices;
  const sodax = await getSodax();
  const now = Math.floor(Date.now() / 1000);
  const prices: Prices = new Map();
  await Promise.all(
    symbols.map(async (symbol) => {
      const r = await sodax.backendApi.getOracleCandles({ symbol, interval: '1m', from: now - 30 * 60, to: now + 60 });
      const close = r.ok ? Number(r.value.candles.at(-1)?.close) : NaN;
      if (Number.isFinite(close) && close > 0) prices.set(symbol, close);
    }),
  );
  if (prices.size === 0) throw new Error('Sodax’s price oracle returned no prices');
  cached = { at: Date.now(), symbols: key, prices };
  return prices;
}
