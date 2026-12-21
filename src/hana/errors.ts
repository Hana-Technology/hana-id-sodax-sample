// Turns whatever a Hana call rejected with into something to show the user and to send Hana's support.
//
// - `hana.*` methods reject with a HanaError: `code` is a string ('login_cancelled', …) or a number (4001, …).
// - `hana.ethereum` (EIP-1193) and the Sodax EVM adapter reject with a ProviderRpcError: `code` is always a number and
//   the Hana code is in `data.code`.
// - Either way `data.reason` refines the code, and an error that came from Hana's API carries `data.requestId`.
// - A `4001` from a request whose window was open says why from SDK 0.9.0 (`data.reason`: `rejected`, `window_closed`,
//   `timed_out`; USER_REJECTED_HINTS). A missing reason is unknown, never a Reject.
// - A mainnet demo refusal over the cap carries Hana's value of the request and the cap (`data.usd`, `data.capUsd`).
// Codes and advice follow docs/integration.md section 13 ("Errors") and section 12 ("Test and live keys").
//
// The demo runs on free tiers, so a limit or an outage (Hana's API, Sodax, a public RPC) is expected now and then. Those
// all get one message (BUSY_MESSAGE, `isBusy`), with the code kept in the small print. A few limits last much longer
// than "a few minutes" (a key export's, 3 an hour; identity tokens, also counted per hour): those get their own message
// (`limitText`), with the wait when the error says how long.
//
// NEAR (SDK 0.4.0): the vault's refusals are 4100 with a `near_…` reason; Hana's relayer's (`hana.near.relay`,
// `activate`) carry the API's code in `data.reason` and its HTTP status in `data.status` (4xx: 4100, 429:
// `rate_limited`, 5xx: `api_unavailable`). Section 8, "NEAR".
//
// What the user reads (SDK 0.5.0, section 13 "What to show your user"): Journear's errors carry `userMessage`, a plain
// sentence the SDK works out from the code and `data.reason` alone, and `userMessageFor(code, data)` gives the same for
// a code read elsewhere. The sample shows it, except where the sample knows more: its long limits (with the wait), a
// mainnet demo refusal (Journear-internal: the SDK has no sentence for it), and a reason the SDK words only by its code
// while the sample has a closer line (some NEAR relayer reasons, email sharing's `off`, the vault's load reasons).
import { type HanaDisconnect, userMessageFor } from '@hana-id/web';
import { SODAX_UNAVAILABLE_CODE } from '../sodax/cooldown';

export interface ErrorInfo {
  /** The Hana code: the string code when there is one ('mainnet_not_allowed' style reasons are in `reason`). */
  code: string;
  /** The numeric EIP-1193 code, when the error came from the provider. */
  rpcCode: number | null;
  reason: string | null;
  /** The Hana API request ID: send it to Hana with the user's Support ID. */
  requestId: string | null;
  /** `mainnet_demo_over_cap`: what Hana valued the request at, and its per-transaction cap, as `$12.40`. */
  usd: string | null;
  capUsd: string | null;
  message: string;
  /** What the user (or you) can do about it, in plain words. */
  hint: string;
  /** A limit or an outage (`isBusy`): the notices show BUSY_MESSAGE instead of `hint`, and keep the details. */
  demoBusy: boolean;
  /**
   * A limit with a long wait (`limitText`): what it is and when to try again. Set, it is also the `hint`, and
   * `demoBusy` is false (the busy message would say "a few minutes").
   */
  limit: string | null;
}

/**
 * The call that failed, where its limit depends on it: `exportKey()`, the identity token (`getIdentityToken()`), or a
 * gasless NEAR write (`hana.near.relay` / `activate`).
 */
export type LimitedAction = 'key_export' | 'identity_token' | 'near_relay' | 'evm_sponsored';

/** The one message for every limit, quota or outage. The title is bold in the notice. */
export const BUSY_TITLE = 'The demo is busy right now.';
export const BUSY_ADVICE = 'Please try again in a few minutes.';
export const BUSY_MESSAGE = `${BUSY_TITLE} ${BUSY_ADVICE}`;

/** HTTP answers that mean "limited" or "not available": Too Many Requests and Service Unavailable. */
const BUSY_STATUSES: ReadonlySet<number> = new Set([429, 503]);

/**
 * Hana codes for a limit or an outage of Hana's API, each with the `data.reason`s that still mean that (`null`: no
 * reason). Any other reason has a cause of its own and keeps its own message: `mainnet_demo_unconfirmed` ("a few
 * seconds"), `path_disputed` (report it), `consent_not_recorded`, `no_share` (this browser's storage).
 */
const BUSY_HANA: Record<string, ReadonlySet<string | null> | 'any'> = {
  rate_limited: 'any',
  api_unavailable: new Set([
    null,
    'email_match_unavailable',
    'path_unconfirmed',
    // Hana's NEAR relayer, or NEAR testnet behind it, is busy or down for a moment.
    'relayer_busy',
    'relayer_unavailable',
    'near_unavailable',
    'near_rpc_unavailable',
    'rate_limiter_unavailable',
    'directory_unavailable',
  ]),
  identity_unavailable: new Set([null]),
};

/** How limits read in the messages of the chain readers (viem's "Status: 429", "Horizon answered 503") and of Sodax. */
const BUSY_TEXT =
  /too many requests|rate.?limit|quota|service unavailable|temporarily[ _](?:blocked|unavailable)|(?:status|answered|http|code)[^0-9a-z]{0,3}(?:429|503)\b/i;

function busyStatus(v: unknown): boolean {
  return (typeof v === 'number' && BUSY_STATUSES.has(v)) || (typeof v === 'string' && /^\d+$/.test(v) && BUSY_STATUSES.has(Number(v)));
}

/**
 * True when a failure is a limit, a quota or an outage rather than something about the request: HTTP 429 or 503 (on
 * the error, its `data`, its `response` or a `cause`), Hana's `rate_limited`, `api_unavailable` and
 * `identity_unavailable` (BUSY_HANA), the page's own Sodax pause, or a message that says so. Takes anything thrown, a
 * Sodax failure (`{ code, message }`) or a plain message.
 */
export function isBusy(e: unknown, depth = 0): boolean {
  if (typeof e === 'string') return BUSY_TEXT.test(e);
  if (!e || typeof e !== 'object' || depth > 4) return false;
  const err = e as { code?: unknown; status?: unknown; message?: unknown; data?: unknown; response?: unknown; cause?: unknown };
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  const hanaCode = str(data.code) ?? (typeof err.code === 'string' ? err.code : null);
  if (hanaCode !== null && hanaCode in BUSY_HANA) {
    const reasons = BUSY_HANA[hanaCode];
    return reasons === 'any' || !!reasons?.has(str(data.reason));
  }
  if (hanaCode === SODAX_UNAVAILABLE_CODE) return true;
  const response = (err.response && typeof err.response === 'object' ? err.response : {}) as { status?: unknown };
  if (busyStatus(err.status) || busyStatus(data.status) || busyStatus(response.status) || busyStatus(err.code)) return true;
  if (typeof err.message === 'string' && BUSY_TEXT.test(err.message)) return true;
  return isBusy(err.cause, depth + 1);
}

/**
 * How long until a limit lifts, when the error says so: `retryAfterMs`, `retryAfterS` or `retryAfter` (seconds), or
 * `retryAtMs` (a time), on the error or its `data`. Hana's SDK 0.4.0 sends none of them with `rate_limited` (the vault
 * keeps the API's Retry-After to itself), so this is null today and the messages say what the limit is instead.
 */
export function retryAfterMs(e: unknown, now = Date.now()): number | null {
  if (!e || typeof e !== 'object') return null;
  const err = e as Record<string, unknown>;
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  for (const src of [data, err]) {
    const ms = num(src.retryAfterMs);
    if (ms !== null) return ms;
    const s = num(src.retryAfterS) ?? num(src.retryAfter);
    if (s !== null) return s * 1000;
    const at = num(src.retryAtMs);
    if (at !== null) return Math.max(0, at - now);
  }
  return null;
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(?:\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A wait in plain words, rounded up: "about a minute", "about 25 minutes", "about 2 hours". */
export function waitText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes === 1) return 'about a minute';
  if (minutes <= 90) return `about ${minutes} minutes`;
  return `about ${Math.ceil(minutes / 60)} hours`;
}

/** docs/integration.md section 4 ("Key export") and section 13: 3 exports an hour for one account in one app. */
export const KEY_EXPORT_LIMIT = 'Key exports are limited to 3 an hour for each wallet.';
/** Section 15 ("Errors"): a few tokens a minute for one session or user, and the app's own quota per minute and per hour. */
export const IDENTITY_TOKEN_LIMIT = 'Identity tokens are limited each minute for every session, and each hour for the whole app.';
/** Hana's NEAR relayer: per minute and per day, for each account and for the app (and a daily NEAR budget per app). */
export const NEAR_RELAY_LIMIT = 'Free NEAR writes are limited each minute and each day, for every account and for the whole app.';
/** `rate_limited` with `data.reason: 'app_budget_exhausted'`: the app's daily NEAR budget at Hana's relayer. */
export const NEAR_APP_BUDGET_LIMIT = 'This app has used up today’s free NEAR writes. Please try again tomorrow (UTC).';

/**
 * The message for a limit whose wait is longer than "a few minutes", or null: a key export's `rate_limited` (named by
 * `action`, or by Hana's own words for it), and an identity token's. With a retry time, it says when; without one,
 * how long it can take.
 */
export function limitText(e: unknown, action?: LimitedAction, now = Date.now()): string | null {
  if (!e || typeof e !== 'object') return null;
  const err = e as { code?: unknown; message?: unknown; data?: unknown };
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  const hanaCode = str(data.code) ?? (typeof err.code === 'string' ? err.code : null);
  if (hanaCode !== 'rate_limited') return null;
  // A gas-free action's limits (per user, per app, failures today): the SDK's sentence says how long to wait.
  if (action === 'evm_sponsored') return sdkSentence(e);
  if (str(data.reason) === 'app_budget_exhausted') return NEAR_APP_BUDGET_LIMIT;
  const exportWords = typeof err.message === 'string' && /key exports?/i.test(err.message);
  const which: LimitedAction | null = exportWords ? 'key_export' : action ?? null;
  if (which === null) return null;
  const wait = retryAfterMs(e, now);
  if (which === 'near_relay')
    return `${NEAR_RELAY_LIMIT} ${wait !== null ? `Please try again in ${waitText(wait)}.` : 'Please try again in a minute. If this keeps showing, today’s limit is used up.'}`;
  if (which === 'key_export')
    return `${KEY_EXPORT_LIMIT} ${wait !== null ? `Please try again in ${waitText(wait)}.` : 'Please try again later: it can take up to an hour.'}`;
  return `${IDENTITY_TOKEN_LIMIT} ${
    wait !== null
      ? `Please try again in ${waitText(wait)}.`
      : 'Please try again in a minute. If this keeps showing, the hourly limit is used up: it can take up to an hour.'
  }`;
}

/**
 * Hana signed this device out of the app (section 3, "disconnect"; section 4, "Signed out from Hana"): the user did it
 * from Hana's own page, another tab of this app signed in again, or the user signed out other devices from another
 * one. The vault is fine, so this asks for a new sign-in, not a reload. Both a request refused for it (4900 with
 * `data.reason: 'signed_out'`) and the `disconnect` event (`reason: 'signed_out'`, SDK 0.3.1) read this way.
 */
export const SIGNED_OUT_HINT = 'You were signed out on this device (from Passport Home, another tab or another device). Sign in again.';

/**
 * What to tell the user about a `disconnect` event, or null when Hana didn't say why (a plain 4900: the page shows
 * its signed-out state and, if the vault itself is gone, the status says so).
 */
export function disconnectHint(event: HanaDisconnect): string | null {
  return event.reason === 'signed_out' ? SIGNED_OUT_HINT : null;
}

const HINTS: Record<string, string> = {
  '4001': 'The request was declined or the Journear window was closed. Try again when you are ready.',
  '4100': 'Journear did not allow this request. Check that you are signed in and on a test network.',
  '4200': 'Journear does not support this method.',
  '4900': 'The connection to Journear was lost. Reload the page and sign in again.',
  '4902': 'This chain is not set up in createHana({ evm: { chains } }).',
  vault_unavailable: 'Journear could not load. Check that this page’s origin is allowed for your publishable key.',
  popup_blocked: 'The browser blocked the Journear window. Allow pop-ups for this site and try again.',
  coop_blocks_popup: 'The Journear window closed before it connected. Check the page’s Cross-Origin-Opener-Policy.',
  login_timeout: 'Sign-in took too long. Try again.',
  login_cancelled: 'Sign-in was cancelled. You can start again at any time.',
  login_method_unavailable: 'This sign-in method is not turned on for this app yet. Try the other one.',
  code_invalid: 'That email code was not accepted. Request a new code and try again.',
  challenge_expired: 'The email code expired. Request a new one.',
  link_pending: 'This sign-in method is waiting to join an existing wallet. Use the wallet’s other method for now.',
  link_refused: 'These sign-in methods can’t be linked. The wallet’s own method still works.',
  google_error: 'Google returned an error. Try again.',
  rate_limited: 'Too many requests in a short time. Wait a minute and try again.',
  api_unavailable: 'Journear’s service did not answer. Try again in a few minutes.',
  identity_unavailable: 'Journear could not issue an identity token right now. Try again shortly.',
  session_ended: 'Your Journear session has ended. Sign in again.',
  storage_unavailable: 'The browser blocked the storage Journear needs. Allow site data or try another browser.',
  email_sharing_unavailable: 'Journear can’t ask for the email right now. Try again in a moment.',
  busy: 'Journear is busy with a sign-in or a key export. Try again when it finishes.',
  derive_failed: 'Journear could not prepare the wallet. Sign in again.',
  // The NEAR step's own reads and steps (src/hana/near.ts).
  near_rpc_failed: 'This page couldn’t read NEAR testnet (its RPC didn’t answer). Check your connection and try again.',
  near_account_pending: 'Journear’s relayer is still creating your NEAR account. Wait a few seconds and try again.',
  near_nonce_wait: 'NEAR testnet needs a new block before this request. Wait a few seconds and try again.',
};

const FRESH_READ = 'Try again: the page reads a fresh one.';

/**
 * NEAR's `data.reason`s: the vault's refusals before its window (4100) and Hana's relayer's answers. A refused write
 * sent nothing. (docs/integration.md section 8, "NEAR"; the relayer's codes are those of Hana's API.)
 */
const NEAR_REASON_HINTS: Record<string, string> = {
  // The vault, before any window.
  near_key_unknown: 'Your NEAR account isn’t on testnet yet, so Journear can’t check this request. Try again: the page creates it first.',
  near_block_unknown: 'Journear couldn’t find this request’s block on NEAR testnet. Try again.',
  near_network_mismatch: 'Refused: this request names a block of another NEAR network than the one it says.',
  near_delegate_nonce_used: `That request’s number (nonce) was already used, perhaps by another tab. ${FRESH_READ}`,
  near_delegate_nonce_stale: `That request was prepared too long ago. ${FRESH_READ}`,
  near_delegate_nonce_too_large: 'Journear refused the request’s number for NEAR testnet’s current block. Wait a few seconds and try again.',
  near_delegate_expiry: `The request expired before it was approved. ${FRESH_READ}`,
  near_delegate_test_app_action: 'Refused: a test app’s gasless NEAR request may only call a contract or send NEAR.',
  near_delegate_test_app_receiver: 'Refused: a test app’s gasless NEAR request may only go to a .testnet account other than your own.',
  near_relayed_delegate: 'Refused: Journear doesn’t sign a transaction that relays someone else’s request.',
  near_rpc_single_provider: 'This Journear environment can’t check a test app’s NEAR request right now. Tell Journear.',
  // Hana's relayer.
  near_account_unrecorded: 'Journear is still setting up your NEAR account for this app (it takes a few seconds after you sign in). Try again in a moment.',
  receiver_not_allowed: 'Journear’s relayer pays only for calls to the contracts Journear allows (on sandbox-dev, the demo guestbook).',
  action_not_allowed: 'Journear’s relayer pays only for contract calls, and refused this request.',
  deposit_not_allowed: 'Journear’s relayer refused a request that attaches NEAR: it pays only for calls with no deposit.',
  gas_too_high: 'Journear’s relayer refused the request’s gas: it pays for at most 10 Tgas.',
  sender_not_implicit: 'Journear’s relayer acts only for Journear’s own NEAR accounts.',
  account_not_activated: 'Your NEAR account isn’t on testnet yet. Try again: the page creates it first.',
  access_key_missing: 'Your NEAR account no longer has its Journear key on testnet, so the relayer can’t act for it.',
  delegate_nonce_used: `That request’s number (nonce) was already used, perhaps by another tab. ${FRESH_READ}`,
  delegate_nonce_too_large: 'Journear’s relayer refused the request’s number for NEAR testnet’s current block. Wait a few seconds and try again.',
  delegate_expired: `The signed request expired before the relayer sent it. ${FRESH_READ}`,
  block_height_too_far: `The signed request expires too far ahead for Journear’s relayer. ${FRESH_READ}`,
  already_relayed: 'Journear’s relayer sent this exact request a moment ago. Refresh the guestbook to see it.',
  contract_rejected: 'The guestbook contract refused the message (1 to 200 characters). Nothing was stored.',
  delegate_rejected: `NEAR testnet refused the signed request. ${FRESH_READ}`,
  timeout: 'NEAR testnet hasn’t confirmed it yet: it may still land. Refresh the guestbook in a moment.',
  relay_budget_exhausted: 'Journear’s free NEAR writes are used up for today, for every app. Please try again tomorrow (UTC).',
  not_enough_balance: 'Journear’s relayer is low on testnet NEAR right now. Tell Journear.',
  relayer_unconfigured: 'Journear’s relayer isn’t set up on this environment. Tell Journear.',
};

/**
 * The `data.reason`s of Hana's mainnet refusals for a test app: `mainnet_not_allowed` (no mainnet demo for the app, or
 * a mainnet the demo doesn't cover) and the demo's own. Each comes before any Hana window, with nothing signed.
 */
export const MAINNET_REFUSAL_REASONS: ReadonlySet<string> = new Set([
  'mainnet_not_allowed',
  'mainnet_demo_over_cap',
  'mainnet_demo_unknown_call',
  'mainnet_demo_wrong_destination',
  'mainnet_demo_unpriced',
  'mainnet_demo_prices_stale',
  // `api_unavailable` with this reason: the vault couldn't confirm with Hana's API that the demo is on (section 12).
  'mainnet_demo_unconfirmed',
]);

/**
 * Why a request with Journear's window open wasn't signed (SDK 0.9.0, section 13 "Why a request wasn't signed"): a
 * `4001`'s `data.reason`. The SDK's own sentence is the same for all three, so the sample words each. A `4001` with no
 * reason (an older Journear side, or a cause none of the three names) is unknown, never a Reject: it keeps the SDK's
 * sentence. Keyed by code, since `rejected` and `timed_out` mean other things under other codes.
 */
export const USER_REJECTED_HINTS: Readonly<Record<'rejected' | 'window_closed' | 'timed_out', string>> = {
  rejected: 'You rejected this in Journear. Nothing was signed.',
  window_closed: 'The Journear window closed before you answered. Nothing was signed.',
  timed_out: 'No answer in 5 minutes, so it timed out. Nothing was signed.',
};

/**
 * WORDING NEEDED (Tech Lead, M7 P3 review): the line for a `4001` with no known reason. The vault sends no reason for
 * an Approve whose digest didn't match (`unmatched`), for an export window closed, and on an older Journear side; the
 * SDK's sentence then says "You rejected this…", which may not be true. Not rendered: USER_REJECTED_UNKNOWN_HINT stays
 * null (the SDK's sentence, as before) until the Tech Lead's line replaces it.
 */
export const USER_REJECTED_UNKNOWN_WORDING_NEEDED = '[wording needed: a 4001 with no known reason]';
export const USER_REJECTED_UNKNOWN_HINT: string | null = null;

const isKnownRejectReason = (reason: string | null): boolean => reason !== null && Object.hasOwn(USER_REJECTED_HINTS, reason);

const REASON_HINTS: Record<string, string> = {
  '4900:signed_out': SIGNED_OUT_HINT,
  '4001:rejected': USER_REJECTED_HINTS.rejected,
  '4001:window_closed': USER_REJECTED_HINTS.window_closed,
  '4001:timed_out': USER_REJECTED_HINTS.timed_out,
  mainnet_not_allowed:
    'This is a test app (pk_test_ key): Journear signs for test networks only (and, under Journear’s mainnet demo, Base and Stellar) and refused before signing.',
  mainnet_demo_over_cap: 'Over Journear’s mainnet demo limit per transaction (fee included). Nothing was signed: try a smaller amount.',
  mainnet_demo_unknown_call: 'Journear’s mainnet demo can’t tell how much this request could move, so it refused before signing.',
  mainnet_demo_wrong_destination: 'Journear’s mainnet demo refused before signing: this would send funds to a wallet that isn’t yours.',
  mainnet_demo_unpriced: 'This moves an asset Journear’s mainnet demo has no price for (it prices ETH, XLM, USDC and EURC), so it refused before signing.',
  mainnet_demo_prices_stale: 'Journear’s mainnet demo prices have expired, so it signs nothing until Journear reviews them. Tell Journear.',
  mainnet_demo_unconfirmed: 'Journear couldn’t confirm that the mainnet demo is on for this app just now. Nothing was signed: try again in a few seconds.',
  'email_sharing_unavailable:off':
    'Email sharing is off for this app. Turn it on in Journear’s partner portal, on the app’s Login & sessions page (“When the app asks”).',
  'email_sharing_unavailable:no_address': 'Journear has no email address for this session. Sign in again, then try once more.',
  'email_sharing_unavailable:unavailable': 'Journear’s email sharing isn’t available right now. Try again in a moment.',
  ...NEAR_REASON_HINTS,
  no_answer:
    'The Journear vault did not answer. Usually this page’s origin is not (yet) an allowed origin for the key, or the key is unknown. On sandbox-dev a new origin takes effect 60 seconds after Journear announces it by email (within about 5 minutes of the request), and a localhost origin on a test app as soon as it is announced.',
  csp_frame_src: 'This page’s Content-Security-Policy blocks the Journear vault frame. Allow it in frame-src.',
  frame_timeout: 'The Journear vault frame did not load in time. Check the network and reload.',
  ready_timeout: 'Journear answered but did not finish starting. Reload in a moment.',
  popup_closed: 'The Journear window was closed before sign-in finished.',
  raw_not_allowed_for_test_apps: 'Raw signing is never available to test apps.',
  receipt_rpc_unreachable: 'The RPC used for receipts could not be reached. Nothing was signed.',
  receipt_rpc_wrong_chain: 'The receipt RPC is on a different chain than the provider.',
};

function str(v: unknown): string | null {
  return typeof v === 'string' && v ? v : null;
}

/** `data.usd` and `data.capUsd`: section 12 documents them as strings such as `"$12.40"`, always rounded up to the cent. */
export function usdText(v: unknown): string | null {
  return typeof v === 'string' && /^\$\d+\.\d{2}$/.test(v) ? v : null;
}

/** `$12.40` → 12.4; for scaling an amount only (Hana's numbers to compare with are `usdMicros`). */
export function usdNumber(text: string | null): number | null {
  return text ? Number(text.slice(1)) : null;
}

const JOURNEAR_CODE = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * The code and `data` the SDK words an error by, as its `userMessage` getters read them: a ProviderRpcError's Journear
 * code in `data.code` with its own `data.data`, else the error's `code` and `data`. Null for an error that isn't
 * Journear's (no `userMessage` getter and no Journear string code in `data.code`), so a Sodax or RPC failure never gets
 * the SDK's generic sentence.
 */
function sdkKey(e: unknown): { code: unknown; data: unknown } | null {
  if (!e || typeof e !== 'object') return null;
  const err = e as { code?: unknown; data?: unknown; userMessage?: unknown };
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  const inner = typeof data.code === 'string' && JOURNEAR_CODE.test(data.code) ? { code: data.code, data: data.data } : null;
  if (typeof err.userMessage === 'string') return inner ?? { code: err.code, data: err.data };
  return inner;
}

/** The SDK's plain sentence for a Journear error (`userMessage`, or `userMessageFor` for a wrapped one), else null. */
export function sdkSentence(e: unknown): string | null {
  const key = sdkKey(e);
  if (!key) return null;
  const own = (e as { userMessage?: unknown }).userMessage;
  return typeof own === 'string' ? own : userMessageFor(key.code, key.data);
}

/** True when the SDK has a sentence for this error's reason, not only for its code. */
function sdkSentenceIsSpecific(e: unknown): boolean {
  const key = sdkKey(e);
  return key !== null && userMessageFor(key.code, key.data) !== userMessageFor(key.code, undefined);
}

/**
 * `action` names the call that failed, for the limits that depend on it (`limitText`). `unknownRejectLine`: the line
 * for a 4001 with no known reason (USER_REJECTED_UNKNOWN_HINT; null keeps the SDK's sentence).
 */
export function describeError(e: unknown, action?: LimitedAction, { unknownRejectLine = USER_REJECTED_UNKNOWN_HINT }: { unknownRejectLine?: string | null } = {}): ErrorInfo {
  const err = (e ?? {}) as { code?: unknown; message?: unknown; data?: unknown; requestId?: unknown };
  const data = (err.data && typeof err.data === 'object' ? err.data : {}) as Record<string, unknown>;
  const rpcCode = typeof err.code === 'number' ? err.code : null;
  // The provider puts the Hana code in data.code; a HanaError has it in code itself.
  const hanaCode = str(data.code) ?? (typeof err.code === 'string' ? err.code : null);
  const code = hanaCode ?? (rpcCode !== null ? String(rpcCode) : 'unknown');
  const reason = str(data.reason);
  const requestId = str(err.requestId) ?? str(data.requestId);
  const message = str(err.message) ?? String(e);
  const usd = usdText(data.usd);
  const capUsd = usdText(data.capUsd);
  const overCap =
    reason === 'mainnet_demo_over_cap' && usd && capUsd
      ? `Journear values this request at ${usd}, over its mainnet demo limit of ${capUsd} per transaction (fee included). Nothing was signed: try a smaller amount.`
      : null;
  const limit = limitText(e, action);
  const sentence = sdkSentence(e);
  const sampleReason = reason ? (REASON_HINTS[`${code}:${reason}`] ?? REASON_HINTS[reason]) : undefined;
  const hint =
    limit ??
    overCap ??
    (reason && MAINNET_REFUSAL_REASONS.has(reason) ? sampleReason : undefined) ??
    (sentence !== null && sdkSentenceIsSpecific(e) ? sentence : undefined) ??
    sampleReason ??
    (code === '4001' && !isKnownRejectReason(reason) ? (unknownRejectLine ?? undefined) : undefined) ??
    sentence ??
    HINTS[code] ??
    (rpcCode !== null ? HINTS[String(rpcCode)] : undefined) ??
    'Something went wrong. If it keeps happening, send Journear the details below.';
  return { code, rpcCode: rpcCode !== null && String(rpcCode) !== code ? rpcCode : null, reason, requestId, usd, capUsd, message, hint, demoBusy: limit === null && isBusy(e), limit };
}

/** True for any of Hana's mainnet refusals of a test app (MAINNET_REFUSAL_REASONS). */
export const isMainnetRefusal = (error: unknown): boolean => {
  const reason = describeError(error).reason;
  return reason !== null && MAINNET_REFUSAL_REASONS.has(reason);
};

/** One line for a support ticket: what Hana asks for in docs/integration.md "Getting help". */
export function supportLine(info: ErrorInfo, supportId: string | null, at: Date = new Date()): string {
  return [
    `code=${info.code}`,
    info.rpcCode !== null ? `rpc=${info.rpcCode}` : null,
    info.reason ? `reason=${info.reason}` : null,
    info.usd ? `usd=${info.usd}` : null,
    info.capUsd ? `capUsd=${info.capUsd}` : null,
    info.requestId ? `requestId=${info.requestId}` : null,
    supportId ? `supportId=${supportId}` : null,
    `at=${at.toISOString()}`,
    `origin=${typeof location !== 'undefined' ? location.origin : 'n/a'}`,
  ]
    .filter(Boolean)
    .join(' ');
}
