// When Sodax's API limits a client it answers without CORS headers, so the browser only reports "Failed to fetch": the
// page can't tell a limit from a network problem. Either way, asking again at once makes it worse, so after a failure
// the page stops calling for a while: 30 s, doubling to 5 minutes, and back to normal after one good answer.

const FIRST_MS = 30_000;
const MAX_MS = 5 * 60_000;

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

/** For tests. */
export const resetSodaxCooldown = noteSodaxAnswered;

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
