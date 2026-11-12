// NEAR through Hana's signer (`hana.near`, SDK 0.4.0): the user's implicit account on NEAR testnet, a gasless write
// to a guestbook through Hana's relayer, and NEP-413 message signing. docs/integration.md section 8, "NEAR".
//
// Hana signs and relays; the page builds the bytes and reads what it needs from a NEAR RPC, BEFORE the click. The
// bytes come from @hana-id/core/near's borsh codec (the one Hana's vault decodes with); @near-js/transactions'
// `encodeDelegateAction` gives the same bytes if you already use near-api-js.
//
// Everything read from NEAR is untrusted: anyone can write anything to the guestbook. `parseMessages` keeps only
// well-formed entries and `displayText` neutralises invisible and direction-changing characters; React then puts the
// text in text nodes (never use dangerouslySetInnerHTML for chain data).
import { nearImplicitPublicKey } from '@hana-id/core';
import { encodeNearDelegateAction, encodeNep413Message, nearDelegateNonce } from '@hana-id/core/near';
import type { HanaNear } from '@hana-id/web';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The guestbook contract's limit: 1 to 200 characters (Unicode scalar values) after trimming. */
export const GUESTBOOK_MAX_CHARS = 200;

/** A failure of the page's own NEAR step, with a code src/hana/errors.ts turns into plain words. */
export const nearPageError = (code: 'near_rpc_failed' | 'near_account_pending' | 'near_nonce_wait', message: string) =>
  Object.assign(new Error(message), { code });

// ---- reads from NEAR testnet (before the click) ----

/**
 * One NEAR JSON-RPC call, trying each endpoint in turn until one answers: a `result`, or a definite `HANDLER_ERROR`
 * ("this account doesn't exist" is an answer, not an outage).
 */
export async function nearRpc(urls: readonly string[], method: string, params: unknown, fetchImpl: FetchLike = fetch): Promise<Obj> {
  for (const url of urls) {
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'sample', method, params }),
        credentials: 'omit',
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) continue;
      const body: unknown = await res.json();
      if (isObj(body) && ('result' in body || (isObj(body.error) && body.error.name === 'HANDLER_ERROR'))) return body;
    } catch {
      // the next endpoint
    }
  }
  throw nearPageError('near_rpc_failed', `NEAR testnet's RPC gave no usable answer to ${method}`);
}

/** The user's key as NEAR testnet reports it: its nonce and the final block height it was read at. */
export interface KeyState {
  nonce: bigint;
  blockHeight: bigint;
}

/** `view_access_key` at final, or null while the account (or this key) isn't on testnet yet. */
export async function readKey(urls: readonly string[], accountId: string, publicKey: string, fetchImpl?: FetchLike): Promise<KeyState | null> {
  const params = { request_type: 'view_access_key', finality: 'final', account_id: accountId, public_key: publicKey };
  const body = await nearRpc(urls, 'query', params, fetchImpl);
  const r = body.result;
  if (isObj(r) && Number.isSafeInteger(r.nonce) && Number.isSafeInteger(r.block_height)) {
    return { nonce: BigInt(r.nonce as number), blockHeight: BigInt(r.block_height as number) };
  }
  const cause = isObj(body.error) && isObj(body.error.cause) ? body.error.cause.name : null;
  if (cause === 'UNKNOWN_ACCOUNT' || cause === 'UNKNOWN_ACCESS_KEY' || (isObj(r) && typeof r.error === 'string')) return null;
  throw nearPageError('near_rpc_failed', "NEAR testnet's RPC gave no usable answer to view_access_key");
}

export interface GuestbookMessage {
  index: number;
  accountId: string;
  text: string;
  timestampMs: number;
}

/** How many messages the page lists (the contract keeps the latest 50). */
export const GUESTBOOK_LIST_LIMIT = 10;

/** The guestbook's latest messages, newest first: its `get_messages` view, parsed strictly (`parseMessages`). */
export async function readGuestbook(urls: readonly string[], guestbook: string, fetchImpl?: FetchLike): Promise<GuestbookMessage[]> {
  const args = btoa(JSON.stringify({ limit: GUESTBOOK_LIST_LIMIT }));
  const params = { request_type: 'call_function', finality: 'optimistic', account_id: guestbook, method_name: 'get_messages', args_base64: args };
  const body = await nearRpc(urls, 'query', params, fetchImpl);
  const bytes = isObj(body.result) ? body.result.result : null;
  if (!Array.isArray(bytes) || bytes.length > 256 * 1024 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw nearPageError('near_rpc_failed', 'get_messages returned no bytes');
  }
  try {
    return parseMessages(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes as number[]))));
  } catch {
    throw nearPageError('near_rpc_failed', 'get_messages returned no JSON');
  }
}

/** Implicit (64 hex) or named NEAR account ids: anything else in a guestbook entry is dropped. */
const ACCOUNT_ID = /^(?=.{2,64}$)(?:[a-z\d]+[-_])*[a-z\d]+(?:\.(?:[a-z\d]+[-_])*[a-z\d]+)*$/;

/** `get_messages`' answer, untrusted: only well-formed entries, at most GUESTBOOK_LIST_LIMIT, newest first. */
export function parseMessages(value: unknown): GuestbookMessage[] {
  if (!Array.isArray(value)) return [];
  const out: GuestbookMessage[] = [];
  for (const m of value.slice(0, 50)) {
    if (!isObj(m)) continue;
    const { index, account_id, text, block_timestamp_ms } = m;
    if (!Number.isSafeInteger(index) || (index as number) < 0) continue;
    if (typeof account_id !== 'string' || !ACCOUNT_ID.test(account_id)) continue;
    if (typeof text !== 'string' || text.length > 4 * GUESTBOOK_MAX_CHARS) continue;
    if (!Number.isSafeInteger(block_timestamp_ms) || (block_timestamp_ms as number) < 0) continue;
    out.push({ index: index as number, accountId: account_id, text, timestampMs: block_timestamp_ms as number });
  }
  return out.sort((a, b) => b.index - a.index).slice(0, GUESTBOOK_LIST_LIMIT);
}

/** Control, format (bidi, zero-width), private-use and separator characters, and lone surrogates. */
const UNSAFE = /^[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]$/u;
const PICTOGRAPH = /^\p{Extended_Pictographic}$/u;

/**
 * Chain text made safe to show: whitespace controls become spaces, every other unsafe character U+FFFD (so a
 * right-to-left override can't reorder what follows, and hidden characters show), except a zero-width joiner inside
 * an emoji sequence; cut to `max` characters. Still put it in a text node, never in HTML.
 */
export function displayText(s: string, max = GUESTBOOK_MAX_CHARS): string {
  const cps = [...s.slice(0, max * 4)];
  const out: string[] = [];
  for (let i = 0; i < cps.length && out.length <= max; i++) {
    const c = cps[i]!;
    const prev = cps[i - 1] === '\u{FE0F}' ? cps[i - 2] : cps[i - 1];
    if (c === '\t' || c === '\n' || c === '\r') out.push(' ');
    else if (c === '\u200D' && prev && cps[i + 1] && PICTOGRAPH.test(prev) && PICTOGRAPH.test(cps[i + 1]!)) out.push(c);
    else out.push(UNSAFE.test(c) ? '\u{FFFD}' : c);
  }
  return out.length > max ? `${out.slice(0, max).join('')}…` : out.join('');
}

/** `6e5e4e…f35000` for an implicit account; a named one as is. */
export const shortAccount = (id: string) => (/^[0-9a-f]{64}$/.test(id) ? `${id.slice(0, 6)}…${id.slice(-6)}` : id);

// ---- the guestbook write: what the user signs ----

export type TextCheck = { ok: true; text: string; chars: number } | { ok: false; reason: 'empty' | 'too_long' | 'malformed'; chars: number };

/** The text `add_message` would store, or why the contract would refuse it (checked before anything is signed). */
export function checkGuestbookText(raw: string): TextCheck {
  // Rust's trim (the contract's): Unicode White_Space, which differs from JavaScript's at U+0085 and U+FEFF.
  const text = raw.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
  const chars = [...text].length; // an emoji is 1, as Rust's chars() counts
  if (/\p{Cs}/u.test(text)) return { ok: false, reason: 'malformed', chars };
  if (chars === 0) return { ok: false, reason: 'empty', chars };
  if (chars > GUESTBOOK_MAX_CHARS) return { ok: false, reason: 'too_long', chars };
  return { ok: true, text, chars };
}

/** Gas for `add_message` (it burns about 1.5 Tgas). Hana's relayer on sandbox-dev pays for at most 10 Tgas. */
export const GUESTBOOK_GAS = 10_000_000_000_000n;
/** How long the signed request stays valid: about 10 minutes of testnet blocks after the read. */
export const DELEGATE_TTL_BLOCKS = 600n;

/**
 * The borsh NEP-366 `DelegateAction` for `add_message({ text })` on `guestbook`, from the user's implicit account
 * (an implicit account id is its Ed25519 key in hex: `nearImplicitPublicKey`), with no deposit (the relayer pays only for zero-deposit calls). The nonce
 * is `nearDelegateNonce`'s: above the key's nonce, tied to the block height, and above `lastNonce` (the page's
 * previous write, which the read may not show yet).
 */
export function guestbookDelegate(p: { accountId: string; guestbook: string; text: string; key: KeyState; lastNonce?: bigint }) {
  let nonce: bigint;
  try {
    nonce = nearDelegateNonce({ keyNonce: p.key.nonce, blockHeight: p.key.blockHeight, ...(p.lastNonce !== undefined ? { lastUsed: p.lastNonce } : {}) });
  } catch {
    throw nearPageError('near_nonce_wait', "The key's nonce is at the bound for the block height NEAR reported");
  }
  const delegateAction = encodeNearDelegateAction({
    senderId: p.accountId,
    receiverId: p.guestbook,
    actions: [{ type: 'functionCall', methodName: 'add_message', args: new TextEncoder().encode(JSON.stringify({ text: p.text })), gas: GUESTBOOK_GAS, deposit: 0n }],
    nonce,
    maxBlockHeight: p.key.blockHeight + DELEGATE_TTL_BLOCKS,
    publicKey: { type: 'ed25519', bytes: nearImplicitPublicKey(p.accountId) },
  });
  return { delegateAction, nonce };
}

// ---- Hana's relayer ----

/** Hana's API's `data.reason` on a refused call. */
const reasonOf = (e: unknown): string | null => (isObj(e) && isObj(e.data) && typeof e.data.reason === 'string' ? e.data.reason : null);

/** How long to keep asking while Hana hasn't recorded the user's NEAR account for this app yet. */
export const UNRECORDED_WAIT_MS = 20_000;

/**
 * Calls `call` again while Hana's API answers 409 `near_account_unrecorded` (4100 in the SDK): Hana records the
 * user's NEAR account for your app in the background just after login, usually within a second and at most about
 * 15 s. Retries for about 20 s with a growing pause, and twice on `relayer_busy`; then the last refusal stands. Safe
 * for relay too: a refused call sent nothing.
 */
export async function retryWhileUnrecorded<T>(call: () => Promise<T>, sleep: (ms: number) => Promise<void> = sleepMs): Promise<T> {
  let waited = 0;
  let busy = 0;
  for (let pause = 500; ; pause = Math.min(pause * 2, 4000)) {
    try {
      return await call();
    } catch (e) {
      const reason = reasonOf(e);
      const again = reason === 'relayer_busy' ? busy++ < 2 : reason === 'near_account_unrecorded' && waited + pause <= UNRECORDED_WAIT_MS;
      if (!again) throw e;
      waited += pause;
      await sleep(pause);
    }
  }
}

/**
 * The key's nonce and height, ready for `guestbookDelegate`. A brand-new user's implicit account doesn't exist on
 * testnet until something is sent to it, and Hana won't sign a test app's delegate action for it before then
 * (`near_key_unknown`), so this asks Hana's relayer to create it first: `hana.near.activate()` (no window; harmless
 * when the account exists). Its answer carries the nonce and height the relayer read.
 */
export async function readyKey(near: Pick<HanaNear, 'activate'>, read: () => Promise<KeyState | null>, sleep: (ms: number) => Promise<void> = sleepMs): Promise<KeyState> {
  const key = await read();
  if (key) return key;
  const a = await retryWhileUnrecorded(() => near.activate(), sleep);
  if (typeof a.accessKeyNonce === 'string' && a.blockHeight !== undefined) return { nonce: BigInt(a.accessKeyNonce), blockHeight: BigInt(a.blockHeight) };
  for (let i = 0; i < 10; i++) {
    await sleep(1000); // the RPC can be a block behind the new account
    const k = await read();
    if (k) return k;
  }
  throw nearPageError('near_account_pending', 'The account has no key on testnet yet');
}

/** Refusals that mean the page's read of the key or the height is behind: read again before the next write. */
export const STALE_READ_REASONS: ReadonlySet<string> = new Set([
  'near_delegate_nonce_used',
  'near_delegate_nonce_stale',
  'near_delegate_nonce_too_large',
  'near_delegate_expiry',
  'delegate_nonce_used',
  'delegate_nonce_too_large',
  'delegate_expired',
  'block_height_too_far',
]);

export const isStaleRead = (e: unknown) => STALE_READ_REASONS.has(reasonOf(e) ?? '');

// ---- NEP-413 ----

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/**
 * Checks a `hana.near.signMessage` signature locally, as your backend would: Ed25519 over sha256 of NEP-413's payload
 * (`u32le(2^31 + 413)` ‖ borsh { message, nonce, recipient, callbackUrl }), with the key the implicit account id is.
 * Resolves null when this browser's WebCrypto has no Ed25519. A real backend also issues the nonce and accepts it once.
 */
export async function checkNep413(p: { accountId: string; signature: string; message: string; recipient: string; nonce: Uint8Array<ArrayBuffer> }): Promise<boolean | null> {
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey('raw', nearImplicitPublicKey(p.accountId), { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return null;
  }
  const hash = await crypto.subtle.digest('SHA-256', encodeNep413Message({ message: p.message, nonce: p.nonce, recipient: p.recipient, callbackUrl: null }));
  return crypto.subtle.verify({ name: 'Ed25519' }, key, fromBase64(p.signature), hash);
}
