import { decodeNearDelegateAction, encodeNep413Message, nearDelegateNonceFloor, nearTestAppDelegateProblem, signNep413Message } from '@hana-id/core/near';
import { HanaError } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { nearTestnetConfig } from '../src/hana/config';
import { describeError, isBusy, NEAR_APP_BUDGET_LIMIT, NEAR_RELAY_LIMIT } from '../src/hana/errors';
import {
  DELEGATE_TTL_BLOCKS,
  GUESTBOOK_GAS,
  checkGuestbookText,
  checkNep413,
  displayText,
  guestbookDelegate,
  isStaleRead,
  parseMessages,
  readGuestbook,
  readKey,
  readyKey,
  retryWhileUnrecorded,
  shortAccount,
  type FetchLike,
} from '../src/hana/near';
import { GuestbookList } from '../src/pages/NearPage';

const ACCOUNT = '6e5e4e30'.repeat(8);
const PUBLIC_KEY = 'ed25519:8RqFZBso';
const GUESTBOOK = 'hana-id-guestbook-dev1.testnet';
const RPCS = ['https://a.example', 'https://b.example'];

/** A fake NEAR RPC: `answers` per URL, each a JSON body or an HTTP status. */
function fakeRpc(answers: Record<string, unknown>): { fetch: FetchLike; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetch: async (url) => {
      calls.push(url);
      const a = answers[url];
      if (typeof a === 'number') return new Response('', { status: a });
      if (a === undefined) throw new TypeError('Failed to fetch');
      return Response.json(a);
    },
  };
}

/** A relayer refusal as the SDK makes it (section 8: 4xx → 4100, 429 → rate_limited, 5xx → api_unavailable). */
const relayError = (code: ConstructorParameters<typeof HanaError>[0], status: number, reason: string) =>
  new HanaError(code, 'refused', { status, reason, requestId: 'req_123' });

describe('nearTestnetConfig', () => {
  it('defaults to testnet RPCs and Journear’s sandbox-dev guestbook', () => {
    expect(nearTestnetConfig({})).toEqual({
      rpcUrls: ['https://test.rpc.fastnear.com', 'https://rpc.testnet.near.org'],
      guestbook: GUESTBOOK,
      explorer: 'https://testnet.nearblocks.io',
    });
  });

  it('takes your own RPC first, keeping the public one as fallback', () => {
    expect(nearTestnetConfig({ VITE_NEAR_RPC: 'https://my.rpc' }).rpcUrls).toEqual(['https://my.rpc', 'https://rpc.testnet.near.org']);
    expect(nearTestnetConfig({ VITE_NEAR_RPC: 'https://rpc.testnet.near.org' }).rpcUrls).toEqual(['https://rpc.testnet.near.org']);
  });

  it('accepts only a .testnet guestbook', () => {
    expect(nearTestnetConfig({ VITE_NEAR_GUESTBOOK: 'mine.testnet' }).guestbook).toBe('mine.testnet');
    expect(nearTestnetConfig({ VITE_NEAR_GUESTBOOK: 'guestbook.near' }).guestbook).toBeNull();
    expect(nearTestnetConfig({ VITE_NEAR_GUESTBOOK: 'Not An Account.testnet' }).guestbook).toBeNull();
  });
});

describe('checkGuestbookText', () => {
  it('trims like the contract and counts characters, not UTF-16 units', () => {
    expect(checkGuestbookText('  gm  ')).toEqual({ ok: true, text: 'gm', chars: 2 });
    expect(checkGuestbookText('🌸'.repeat(200))).toEqual({ ok: true, text: '🌸'.repeat(200), chars: 200 });
    // Rust's trim (the contract's) removes U+0085 and keeps U+FEFF; JavaScript's trim does the opposite.
    expect(checkGuestbookText('\u0085gm\uFEFF')).toEqual({ ok: true, text: 'gm\uFEFF', chars: 3 });
  });

  it('refuses what add_message would refuse', () => {
    expect(checkGuestbookText(' \n ')).toEqual({ ok: false, reason: 'empty', chars: 0 });
    expect(checkGuestbookText('x'.repeat(201))).toEqual({ ok: false, reason: 'too_long', chars: 201 });
    expect(checkGuestbookText('a\uD800b')).toMatchObject({ ok: false, reason: 'malformed' });
  });
});

describe('guestbook messages are untrusted', () => {
  it('neutralises direction overrides and hidden characters, keeps emoji sequences', () => {
    expect(displayText('abc\u202Edcba')).toBe('abc\uFFFDdcba');
    expect(displayText('a\u200Bb\u0000c')).toBe('a\uFFFDb\uFFFDc');
    expect(displayText('line\nbreak\ttab')).toBe('line break tab');
    expect(displayText('👩\u200D💻')).toBe('👩\u200D💻');
    expect(displayText('a\u200Db')).toBe('a\uFFFDb');
    expect(displayText('x'.repeat(250))).toBe(`${'x'.repeat(200)}…`);
  });

  it('keeps only well-formed entries, newest first', () => {
    const good = { index: 1, account_id: ACCOUNT, text: 'gm', block_timestamp_ms: 1_700_000_000_000 };
    const list = parseMessages([
      good,
      { ...good, index: 2, account_id: 'alice.testnet' },
      { ...good, index: 3, account_id: '<img src=x>' },
      { ...good, index: 4, text: 42 },
      { ...good, index: -1 },
      'nonsense',
    ]);
    expect(list.map((m) => m.index)).toEqual([2, 1]);
    expect(parseMessages({ not: 'a list' })).toEqual([]);
    expect(parseMessages(Array.from({ length: 30 }, (_, i) => ({ ...good, index: i }))).length).toBe(10);
  });

  it('renders a message as text, never as HTML', () => {
    const html = renderToStaticMarkup(
      createElement(GuestbookList, {
        me: ACCOUNT,
        book: { state: 'ready', reload: async () => {}, messages: [{ index: 0, accountId: 'mallory.testnet', text: '<script>alert(1)</script>', timestampMs: 0 }] },
      }),
    );
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('shortens implicit accounts only', () => {
    expect(shortAccount(ACCOUNT)).toBe('6e5e4e…5e4e30');
    expect(shortAccount('alice.testnet')).toBe('alice.testnet');
  });
});

describe('reads from NEAR testnet', () => {
  const key = { jsonrpc: '2.0', id: 'sample', result: { nonce: 230_000_000_000_007, block_height: 230_000_100, block_hash: 'x', permission: 'FullAccess' } };
  const unknown = { jsonrpc: '2.0', id: 'sample', error: { name: 'HANDLER_ERROR', cause: { name: 'UNKNOWN_ACCOUNT' } } };

  it('reads the key’s nonce and height, falling back to the next RPC', async () => {
    const rpc = fakeRpc({ [RPCS[0]!]: 503, [RPCS[1]!]: key });
    expect(await readKey(RPCS, ACCOUNT, PUBLIC_KEY, rpc.fetch)).toEqual({ nonce: 230_000_000_000_007n, blockHeight: 230_000_100n });
    expect(rpc.calls).toEqual(RPCS);
  });

  it('says null for an account that isn’t on testnet yet', async () => {
    expect(await readKey(RPCS, ACCOUNT, PUBLIC_KEY, fakeRpc({ [RPCS[0]!]: unknown }).fetch)).toBeNull();
  });

  it('fails with near_rpc_failed when no RPC answers', async () => {
    await expect(readKey(RPCS, ACCOUNT, PUBLIC_KEY, fakeRpc({ [RPCS[0]!]: 500, [RPCS[1]!]: { error: { name: 'INTERNAL_ERROR' } } }).fetch)).rejects.toMatchObject({
      code: 'near_rpc_failed',
    });
    expect(describeError(Object.assign(new Error('x'), { code: 'near_rpc_failed' })).hint).toMatch(/couldn’t read NEAR testnet/);
  });

  it('decodes the guestbook’s get_messages bytes', async () => {
    const bytes = [...new TextEncoder().encode(JSON.stringify([{ index: 0, account_id: ACCOUNT, text: 'gm', block_timestamp_ms: 5 }]))];
    const rpc = fakeRpc({ [RPCS[0]!]: { result: { result: bytes, logs: [] } } });
    expect(await readGuestbook(RPCS, GUESTBOOK, rpc.fetch)).toEqual([{ index: 0, accountId: ACCOUNT, text: 'gm', timestampMs: 5 }]);
    await expect(readGuestbook(RPCS, GUESTBOOK, fakeRpc({ [RPCS[0]!]: { result: { result: [0xff] } } }).fetch)).rejects.toMatchObject({ code: 'near_rpc_failed' });
  });
});

describe('guestbookDelegate', () => {
  const k = { nonce: 7n, blockHeight: 230_000_100n };

  it('builds a zero-deposit add_message call that Journear accepts from a test app', () => {
    const { delegateAction, nonce } = guestbookDelegate({ accountId: ACCOUNT, guestbook: GUESTBOOK, text: 'gm', key: k });
    const d = decodeNearDelegateAction(delegateAction);
    expect(d.senderId).toBe(ACCOUNT);
    expect(d.receiverId).toBe(GUESTBOOK);
    expect(d.actions).toHaveLength(1);
    const a = d.actions[0]!;
    expect(a.type === 'functionCall' && { m: a.methodName, gas: a.gas, deposit: a.deposit, args: new TextDecoder().decode(a.args) }).toEqual({
      m: 'add_message',
      gas: GUESTBOOK_GAS,
      deposit: 0n,
      args: '{"text":"gm"}',
    });
    expect(Buffer.from(d.publicKey.bytes).toString('hex')).toBe(ACCOUNT);
    expect(d.maxBlockHeight).toBe(k.blockHeight + DELEGATE_TTL_BLOCKS);
    // Above the vault's floor for the height, not just key nonce + 1 (which near-api-js would pick).
    expect(d.nonce).toBe(nonce);
    expect(nonce > nearDelegateNonceFloor(k.blockHeight)).toBe(true);
    expect(nearTestAppDelegateProblem(d)).toBeNull();
  });

  it('goes above the page’s previous write', () => {
    const first = guestbookDelegate({ accountId: ACCOUNT, guestbook: GUESTBOOK, text: 'a', key: k }).nonce;
    expect(guestbookDelegate({ accountId: ACCOUNT, guestbook: GUESTBOOK, text: 'b', key: k, lastNonce: first }).nonce).toBe(first + 1n);
  });
});

describe('Journear’s relayer', () => {
  const noSleep = vi.fn(async () => {});

  it('retries 409 near_account_unrecorded for about 20 seconds, then gives up', async () => {
    const call = vi.fn().mockRejectedValueOnce(relayError(4100, 409, 'near_account_unrecorded')).mockResolvedValueOnce('ok');
    expect(await retryWhileUnrecorded(call, noSleep)).toBe('ok');
    expect(call).toHaveBeenCalledTimes(2);

    const sleeps: number[] = [];
    const never = vi.fn().mockRejectedValue(relayError(4100, 409, 'near_account_unrecorded'));
    await expect(retryWhileUnrecorded(never, async (ms) => void sleeps.push(ms))).rejects.toMatchObject({ data: { reason: 'near_account_unrecorded' } });
    expect(sleeps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(20_000);
    expect(sleeps.length).toBeGreaterThan(3);
  });

  it('retries relayer_busy twice and nothing else', async () => {
    const busy = vi.fn().mockRejectedValue(relayError('api_unavailable', 503, 'relayer_busy'));
    await expect(retryWhileUnrecorded(busy, noSleep)).rejects.toBeTruthy();
    expect(busy).toHaveBeenCalledTimes(3);
    const refused = vi.fn().mockRejectedValue(relayError(4100, 400, 'receiver_not_allowed'));
    await expect(retryWhileUnrecorded(refused, noSleep)).rejects.toBeTruthy();
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('activates a new account before the first write, and only then', async () => {
    const near = { activate: vi.fn(async () => ({ created: true, accountId: ACCOUNT, accessKeyNonce: '0', blockHeight: 230_000_000 })) };
    expect(await readyKey(near, async () => ({ nonce: 1n, blockHeight: 2n }), noSleep)).toEqual({ nonce: 1n, blockHeight: 2n });
    expect(near.activate).not.toHaveBeenCalled();
    expect(await readyKey(near, async () => null, noSleep)).toEqual({ nonce: 0n, blockHeight: 230_000_000n });
    expect(near.activate).toHaveBeenCalledTimes(1);
  });

  it('reads until the new account’s key shows when the relayer doesn’t say the nonce', async () => {
    const near = { activate: async () => ({ created: true, accountId: ACCOUNT }) };
    const read = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce({ nonce: 3n, blockHeight: 4n });
    expect(await readyKey(near, read, noSleep)).toEqual({ nonce: 3n, blockHeight: 4n });
    await expect(readyKey(near, async () => null, noSleep)).rejects.toMatchObject({ code: 'near_account_pending' });
  });

  it('marks the refusals that mean the page’s read was behind', () => {
    expect(isStaleRead(relayError(4100, 409, 'delegate_nonce_used'))).toBe(true);
    expect(isStaleRead(new HanaError(4100, 'x', { reason: 'near_delegate_nonce_stale' }))).toBe(true);
    expect(isStaleRead(relayError(4100, 400, 'gas_too_high'))).toBe(false);
  });
});

describe('NEAR errors in plain words', () => {
  it('name Journear, not Hana', () => {
    const reasons = ['near_key_unknown', 'near_rpc_single_provider', 'near_account_unrecorded', 'receiver_not_allowed', 'access_key_missing', 'not_enough_balance', 'relayer_unconfigured'];
    for (const reason of reasons) expect(describeError(new HanaError(4100, 'x', { reason })).hint).not.toMatch(/Hana/);
    for (const code of ['near_rpc_failed', 'near_account_pending', 'near_nonce_wait']) expect(describeError(Object.assign(new Error('x'), { code })).hint).not.toMatch(/Hana/);
  });

  it('names the relayer’s refusals and keeps the request ID', () => {
    const info = describeError(relayError(4100, 409, 'near_account_unrecorded'));
    expect(info.hint).toBe('Journear is still setting up your account for this app. Try again in a few seconds.');
    expect(info.requestId).toBe('req_123');
    expect(describeError(relayError(4100, 400, 'receiver_not_allowed')).hint).toBe('Journear doesn’t pay the fee for this kind of request. Nothing was sent.');
    expect(describeError(new HanaError(4100, 'x', { reason: 'near_key_unknown' })).hint).toBe('Your account isn’t set up yet, so nothing was signed. Try again in a moment.');
    expect(describeError(relayError('api_unavailable', 503, 'relay_budget_exhausted')).hint).toMatch(/tomorrow/);
  });

  it('reads relayer outages as busy, and its limits with their own wait', () => {
    expect(isBusy(relayError('api_unavailable', 503, 'relayer_busy'))).toBe(true);
    expect(isBusy(relayError('api_unavailable', 502, 'near_unavailable'))).toBe(true);
    expect(isBusy(relayError('api_unavailable', 503, 'relay_budget_exhausted'))).toBe(false);
    const budget = describeError(relayError('rate_limited', 429, 'app_budget_exhausted'), 'near_relay');
    expect(budget.limit).toBe(NEAR_APP_BUDGET_LIMIT);
    expect(budget.demoBusy).toBe(false);
    const limited = describeError(relayError('rate_limited', 429, 'rate_limited'), 'near_relay');
    expect(limited.limit).toContain(NEAR_RELAY_LIMIT);
  });
});

describe('checkNep413', () => {
  it('verifies a NEP-413 signature with the implicit account’s key, as a backend would', async () => {
    const seed = new Uint8Array(32).fill(7);
    const nonce = new Uint8Array(32).fill(1);
    const p = { message: 'Sign in', recipient: 'localhost:5173', nonce };
    const signed = signNep413Message(seed, encodeNep413Message({ ...p, callbackUrl: null }));
    expect(await checkNep413({ ...p, accountId: signed.accountId, signature: signed.signature })).toBe(true);
    expect(await checkNep413({ ...p, message: 'Sign in!', accountId: signed.accountId, signature: signed.signature })).toBe(false);
    expect(await checkNep413({ ...p, recipient: 'evil.example', accountId: signed.accountId, signature: signed.signature })).toBe(false);
  });
});
