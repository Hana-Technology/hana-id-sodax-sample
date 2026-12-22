// USD prices from Sodax's own oracle (`sodax.backendApi.getOracleCandles`): the close of the latest one-minute candle,
// which Sodax caches for about 10 seconds. Good for showing approximate values, and for "Max" when Journear
// sends no prices of its own; the amount a swap actually returns is the solver's quote.
import './polyfills';
import { askTwice, noteSodaxAnswered, noteSodaxFailure, SODAX_API, sodaxCooldownLeft, sodaxUnavailableMessage } from './cooldown';
import { getSodax } from './sodax';

export type Prices = Map<string, number>;

const CACHE_MS = 30_000;
let cached: { at: number; symbols: string; prices: Prices } | null = null;
let inFlight: { key: string; promise: Promise<Prices> } | null = null;

export async function getUsdPrices(symbols: readonly string[]): Promise<Prices> {
  const key = [...symbols].sort().join(',');
  if (cached && cached.symbols === key && Date.now() - cached.at < CACHE_MS) return cached.prices;
  if (sodaxCooldownLeft() > 0) throw new Error(sodaxUnavailableMessage());
  // One read at a time: callers arriving while it runs share it instead of each asking Sodax again.
  if (inFlight?.key === key) return inFlight.promise;
  const promise = readPrices(symbols, key).finally(() => {
    inFlight = null;
  });
  inFlight = { key, promise };
  return promise;
}

async function readPrices(symbols: readonly string[], key: string): Promise<Prices> {
  const prices = await askTwice<Prices | null>(SODAX_API, { ask: () => askPrices(symbols), failed: (p) => p?.size === 0, paused: () => null });
  if (!prices) throw new Error(sodaxUnavailableMessage());
  if (prices.size === 0) {
    noteSodaxFailure();
    throw new Error('Sodax’s price oracle returned no prices');
  }
  noteSodaxAnswered();
  cached = { at: Date.now(), symbols: key, prices };
  return prices;
}

/** Empty when no price came back. */
async function askPrices(symbols: readonly string[]): Promise<Prices> {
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
  return prices;
}
