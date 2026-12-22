// When Sodax's API limits a client it answers without CORS headers, so the browser only reports "Failed to fetch": the
// page can't tell a limit from a network problem. Either way, asking again at once makes it worse, so after a failure
// the page stops calling for a while: 30 s, doubling to 5 minutes, and back to normal after one good answer. A single
// failed read is asked once more first (`askTwice`), so one lost request doesn't pause anything.

const FIRST_MS = 30_000;
const MAX_MS = 5 * 60_000;
const AGAIN_MS = 2_000;

export const SODAX_UNAVAILABLE_CODE = 'SODAX_UNAVAILABLE';

let failures = 0;
let until = 0;

/** Milliseconds until the page may call Sodax again; 0 when it may now. */
export function sodaxCooldownLeft(now = Date.now()): number {
  return Math.max(0, until - now);
}

export function noteSodaxFailure(now = Date.now()): void {
  until = now + Math.min(FIRST_MS * 2 ** failures, MAX_MS);
  failures += 1;
}

export function noteSodaxAnswered(): void {
  failures = 0;
  until = 0;
}

/** When a kind of read last failed for the first time; 0 when its last answer was good. */
interface Missed {
  at: number;
}
/** Sodax's API (prices, quotes), and the bridge limit, which is read from Sonic's RPC. */
export const SODAX_API: Missed = { at: 0 };
export const BRIDGE_LIMIT: Missed = { at: 0 };

/** For tests. */
export function resetSodaxCooldown(): void {
  noteSodaxAnswered();
  SODAX_API.at = 0;
  BRIDGE_LIMIT.at = 0;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A read that is asked once more, 2 s later, when it fails: only for reads (a quote, a price, the bridge limit), never
 * for building or sending. Reads that fail together are each asked again; one that comes in during those 2 s waits for
 * them to end. After that a failure is final until a good answer (or 30 s), so changing the amount doesn't ask a
 * service that is down again and again. No second request either after a pause, during one, or when `signal` says the
 * answer isn't wanted any more: `paused` then gives the answer.
 */
export async function askTwice<T>(kind: Missed, read: { ask(): Promise<T>; failed(r: T): boolean; paused(): T; signal?: AbortSignal }): Promise<T> {
  const off = () => sodaxCooldownLeft() > 0 || !!read.signal?.aborted;
  const left = () => kind.at + AGAIN_MS - Date.now();
  const missedBefore = Date.now() - kind.at < FIRST_MS;
  if (missedBefore && left() > 0) await wait(left());
  if (off()) return read.paused();
  const first = await read.ask();
  if (!read.failed(first)) {
    kind.at = 0;
    return first;
  }
  if (missedBefore || failures > 0) return first;
  if (Date.now() - kind.at >= FIRST_MS) kind.at = Date.now();
  await wait(left() > 0 ? left() : AGAIN_MS);
  if (off()) return read.paused();
  const second = await read.ask();
  if (!read.failed(second)) kind.at = 0;
  return second;
}

export function sodaxUnavailableMessage(now = Date.now()): string {
  const at = new Date(now + sodaxCooldownLeft(now)).toLocaleTimeString();
  return `Sodax isn’t answering right now, and may be limiting requests from your connection. Paused until ${at} so it can recover.`;
}

/**
 * True when a failed answer means Sodax wasn't reached or refused the client, not that it considered the request. The
 * solver's own refusals (like -23 "Input amount too low") carry a small numeric code.
 */
export function isSodaxTransportFailure(code: string, message: string): boolean {
  if (/failed to fetch|network|timed? ?out|temporarily|too many requests/i.test(message)) return true;
  if (!/^-?\d+$/.test(code)) return true;
  return Number(code) >= 400;
}
