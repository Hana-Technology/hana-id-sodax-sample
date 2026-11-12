import { useHana } from '@hana-id/react';
import type { HanaClient, HanaNear, NearRelayResult } from '@hana-id/web';
import { ArrowClockwise, ArrowSquareOut, CheckCircle, NotePencil, Signature, XCircle } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NEAR_TESTNET } from '../hana/config';
import {
  GUESTBOOK_MAX_CHARS,
  checkGuestbookText,
  checkNep413,
  displayText,
  guestbookDelegate,
  isStaleRead,
  readGuestbook,
  readKey,
  readyKey,
  retryWhileUnrecorded,
  shortAccount,
  type GuestbookMessage,
  type KeyState,
} from '../hana/near';
import { useProgress } from '../progress';
import { href } from '../route';
import { CopyButton } from '../ui/CopyButton';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';
import { useAction } from '../ui/useAction';

const ACCOUNT_CODE = `
const { client, addresses } = useHana();
addresses.near;        // '6e5e4e30…f35000ab' (64 hex)
client.near.accountId; // the same: an implicit account
client.near.publicKey; // 'ed25519:8RqF…'

// It exists on chain once something is sent to it.
// Read its key from any NEAR RPC:
await rpc('query', {
  request_type: 'view_access_key',
  finality: 'final',
  account_id: accountId,
  public_key: publicKey,
}); // → { nonce, block_height, … }`;

const WRITE_CODE = `
import { nearImplicitPublicKey, utf8 } from '@hana-id/core';
import { encodeNearDelegateAction, nearDelegateNonce }
  from '@hana-id/core/near';

// 1. Before the click (no window): Journear's relayer
//    creates a new account; retry its 409
//    near_account_unrecorded for ~20 s after login.
await hana.near.activate();
const key = await rpc('query', { /* view_access_key */ });

// 2. In the click, no await before signing.
const delegateAction = encodeNearDelegateAction({
  senderId: accountId,
  receiverId: guestbook,
  actions: [{
    type: 'functionCall',
    methodName: 'add_message',
    args: utf8(JSON.stringify({ text })),
    gas: 10n ** 13n, // 10 Tgas
    deposit: 0n,     // the relayer pays no deposits
  }],
  nonce: nearDelegateNonce({
    keyNonce: key.nonce, blockHeight: key.block_height,
  }),
  maxBlockHeight: BigInt(key.block_height) + 600n,
  publicKey: {
    type: 'ed25519',
    bytes: nearImplicitPublicKey(accountId),
  },
});
const { signedDelegateAction } =
  await hana.near.signDelegateAction({
    network: 'testnet', delegateAction,
  });

// 3. Journear's relayer wraps it and pays the gas.
const { transactionHash } = await hana.near.relay({
  network: 'testnet', signedDelegateAction,
});`;

const MESSAGE_CODE = `
// NEP-413: proves the user holds the account. Nothing moves.
const nonce = crypto.getRandomValues(new Uint8Array(32));
const { accountId, publicKey, signature } =
  await hana.near.signMessage({
    message, recipient: location.host, nonce,
  });

// Your backend: Ed25519 over sha256(NEP-413 payload),
// with the key accountId is (an implicit account),
// and each nonce accepted once.`;

/** How old a read of the key may be for a click to sign at once. */
const FRESH_MS = 60_000;
/** Background preparation (focus, typing) at most this often. */
const PREP_GAP_MS = 5_000;

const STAGES = {
  reading: 'Reading your NEAR account on testnet…',
  approving: 'Waiting for your approval in the Journear window…',
  relaying: 'Sending it through Journear’s relayer, which pays the fee…',
} as const;

export function NearPage() {
  const { status, client, addresses } = useHana();
  const accountId = addresses?.near ?? null;
  const publicKey = client?.near.publicKey ?? null;

  const head = (
    <PageHead title="NEAR, with no NEAR">
      Every user also has a NEAR account on testnet. Write to a guestbook without holding any NEAR (Journear’s relayer
      pays the fee) and sign a NEP-413 message. Each request opens Journear’s window, which shows exactly what is being
      signed.
    </PageHead>
  );

  if (status !== 'logged_in' || !client) {
    return (
      <>
        {head}
        <SignInFirst what="use NEAR" />
      </>
    );
  }
  // Testnet only. A test app's Hana signs NEAR testnet only (4100 mainnet_not_allowed), its mainnet demo covers Base and
  // Stellar only, and Hana's relayer runs on testnet. With a live key this step shows nothing to sign.
  if (!client.testApp) {
    return (
      <>
        {head}
        <Notice tone="warn">
          <p>This step is for NEAR testnet and a test key (pk_test_…). With a live key it signs nothing.</p>
        </Notice>
      </>
    );
  }
  if (!accountId || !publicKey) {
    return (
      <>
        {head}
        <Notice tone="info">
          <p>Journear hasn’t reported a NEAR account for this session yet (its vault is older than SDK 0.4.0 for a moment during an update). Reload in a minute.</p>
        </Notice>
      </>
    );
  }
  return (
    <>
      {head}
      {/* Keyed by account: switching users starts from a clean slate. */}
      <NearSteps key={accountId} client={client} near={client.near} accountId={accountId} publicKey={publicKey} />
      <div className="next">
        <a className="btn btn-primary" href={href('balances')}>
          Next: balances
        </a>
      </div>
    </>
  );
}

function NearSteps({ client, near, accountId, publicKey }: { client: HanaClient; near: HanaNear; accountId: string; publicKey: string }) {
  const { markDone } = useProgress();
  const guestbook = NEAR_TESTNET.guestbook;
  const key = useNearKey(near, accountId, publicKey);
  const book = useGuestbook(guestbook);

  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [stage, setStage] = useState<keyof typeof STAGES | null>(null);
  const writeAction = useAction<NearRelayResult>();
  const lastNonce = useRef<bigint | undefined>(undefined);

  const [message, setMessage] = useState('Sign in to the Journear Passport × Sodax sample with NEAR');
  const msg = useAction<{ signature: string; publicKey: string; valid: boolean | null }>();

  useEffect(() => {
    if (writeAction.state.status === 'done' || msg.state.status === 'done') markDone('near');
  }, [writeAction.state.status, msg.state.status, markDone]);

  const write = () => {
    if (!guestbook) return;
    const check = checkGuestbookText(text);
    if (!check.ok) {
      setHint(check.reason === 'empty' ? 'Write a message first (1 to 200 characters).' : check.reason === 'too_long' ? `That is ${check.chars} characters: the guestbook takes at most ${GUESTBOOK_MAX_CHARS}.` : 'That text has a broken character the guestbook can’t store. Retype it.');
      return;
    }
    setHint(null);
    // The popup rule (section 8): the signing call must come before any await in the click, so Hana's window can
    // open. With a fresh read the bytes are built and signed right here. Without one (the first seconds, a new
    // account), prepareApproval() opens the window now, in the click, and the request fills it after the reads.
    const fresh = key.fresh();
    const ticket = fresh ? null : client.prepareApproval();
    const task = async () => {
      let k = fresh;
      if (!k) {
        setStage('reading');
        try {
          k = await key.ready();
        } catch (e) {
          ticket?.cancel();
          throw e;
        }
      }
      const { delegateAction, nonce } = guestbookDelegate({ accountId, guestbook, text: check.text, key: k, lastNonce: lastNonce.current });
      setStage('approving');
      const { signedDelegateAction } = await near.signDelegateAction({ network: 'testnet', delegateAction });
      lastNonce.current = nonce;
      setStage('relaying');
      return retryWhileUnrecorded(() => near.relay({ network: 'testnet', signedDelegateAction }));
    };
    writeAction
      .run(task().finally(() => setStage(null)))
      .then(
        () => {
          setText('');
          key.refresh();
          book.reload({ accountId, text: check.text });
        },
        (e: unknown) => {
          if (isStaleRead(e)) key.refresh(); // the read was behind: the next click uses a new one
        },
      );
  };

  const signMessage = () => {
    const nonce = crypto.getRandomValues(new Uint8Array(32));
    const recipient = location.host;
    msg.run(
      near.signMessage({ message, recipient, nonce }).then(async (r) => ({
        signature: r.signature,
        publicKey: r.publicKey,
        // Signed by this user's account, and the signature checks out (WebCrypto Ed25519; null where unsupported).
        valid: r.accountId === accountId && r.publicKey === publicKey ? await checkNep413({ accountId, signature: r.signature, message, recipient, nonce }) : false,
      })),
    );
  };

  return (
    <>
      <Panel id="near-account" title="Your NEAR account" code={ACCOUNT_CODE} codeTitle="hana.near">
        <div className="wallet">
          <div className="wallet-head">
            <span className="wallet-chain">NEAR</span>
            <span className="wallet-net">NEAR testnet, implicit account</span>
          </div>
          <div className="wallet-address">{accountId}</div>
          <div className="wallet-tools">
            <CopyButton value={accountId} label="Copy account" />
            <a href={`${NEAR_TESTNET.explorer}/address/${accountId}`} target="_blank" rel="noreferrer">
              NearBlocks <ArrowSquareOut size={13} aria-hidden />
            </a>
            <span style={{ color: 'var(--muted)' }}>
              {key.state === 'loading' ? (
                <span className="skeleton" style={{ width: 120, display: 'inline-block' }} aria-label="Reading the account" />
              ) : key.state === 'error' ? (
                'Couldn’t read NEAR testnet'
              ) : key.state === 'missing' ? (
                'Not on testnet yet: your first guestbook write creates it, for free'
              ) : (
                'On NEAR testnet'
              )}
            </span>
          </div>
        </div>
        <Notice tone="info">
          <p>Testnet only: this NEAR account comes from Journear’s testnet keys. Never send it mainnet NEAR.</p>
        </Notice>
      </Panel>

      <Panel id="near-write" title="Write to the guestbook with no NEAR" code={WRITE_CODE} codeTitle="signDelegateAction + relay">
        {guestbook ? (
          <>
            <p>
              A message on <span className="mono">{guestbook}</span>, a NEAR testnet contract. You sign a NEP-366 delegate
              action; Journear’s relayer sends it and pays the gas.
            </p>
            <div className="field">
              <label htmlFor="near-text">Message</label>
              <input
                id="near-text"
                className="input"
                value={text}
                maxLength={GUESTBOOK_MAX_CHARS * 4}
                placeholder="gm from NEAR testnet"
                // Interest is the cue to prepare: read the key, and create a new account, before the click.
                onFocus={key.prepare}
                onChange={(e) => {
                  setText(e.target.value);
                  setHint(null);
                  key.prepare();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && !writeAction.running) write();
                }}
              />
              <span className="help">
                {checkGuestbookText(text).chars} / {GUESTBOOK_MAX_CHARS}
              </span>
            </div>
            <div className="actions">
              <button type="button" className="btn btn-primary" disabled={writeAction.running} onClick={write}>
                <NotePencil size={18} aria-hidden />
                {writeAction.running ? 'Writing' : 'Write with no NEAR'}
              </button>
            </div>
            {hint ? <p role="alert">{hint}</p> : null}
            {stage ? <p aria-live="polite">{STAGES[stage]}</p> : null}
            {writeAction.state.status === 'done' ? (
              <div className="result" data-tone="good">
                <div className="result-title">
                  <CheckCircle size={18} weight="fill" aria-hidden /> Written on NEAR testnet. You paid no gas.
                </div>
                <a href={`${NEAR_TESTNET.explorer}/txns/${encodeURIComponent(writeAction.state.value.transactionHash)}`} target="_blank" rel="noreferrer">
                  View the transaction <ArrowSquareOut size={13} aria-hidden />
                </a>
              </div>
            ) : null}
            {writeAction.state.status === 'error' ? <ErrorNotice error={writeAction.state.error} title="Not written." action="near_relay" /> : null}
            <GuestbookList book={book} me={accountId} />
          </>
        ) : (
          <Notice tone="warn">
            <p>No guestbook is configured (VITE_NEAR_GUESTBOOK must be a .testnet account), so there is nothing to write to.</p>
          </Notice>
        )}
      </Panel>

      <Panel id="near-message" title="Sign a message (NEP-413)" code={MESSAGE_CODE} codeTitle="hana.near.signMessage">
        <div className="field">
          <label htmlFor="near-msg">Message</label>
          <input id="near-msg" className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
        </div>
        <div className="actions">
          <button type="button" className="btn btn-primary" disabled={msg.running || !message} onClick={signMessage}>
            <Signature size={18} aria-hidden />
            {msg.running ? 'Waiting for approval' : 'Sign message'}
          </button>
        </div>
        {msg.state.status === 'done' ? (
          <div className="result" data-tone={msg.state.value.valid !== false ? 'good' : undefined}>
            <div className="result-title">
              {msg.state.value.valid !== false ? <CheckCircle size={18} weight="fill" aria-hidden /> : <XCircle size={18} aria-hidden />}
              {msg.state.value.valid === true
                ? 'Signed, and the signature checks out'
                : msg.state.value.valid === null
                  ? 'Signed (this browser can’t check Ed25519 signatures)'
                  : 'Signed, but the signature did not verify'}
            </div>
            <dl className="kv">
              <dt>Key</dt>
              <dd className="mono">{msg.state.value.publicKey}</dd>
              <dt>Signature</dt>
              <dd>
                <div className="hexbox">{msg.state.value.signature}</div>
              </dd>
            </dl>
          </div>
        ) : null}
        {msg.state.status === 'error' ? <ErrorNotice error={msg.state.error} title="Not signed." /> : null}
      </Panel>
    </>
  );
}

type Book = Pick<ReturnType<typeof useGuestbook>, 'messages' | 'state' | 'reload'>;

/** The latest messages. Untrusted chain data: parsed strictly, made safe by displayText, rendered as text only. */
export function GuestbookList({ book, me }: { book: Book; me: string }) {
  return (
    <div className="guestbook">
      <div className="guestbook-head">
        <h3>Latest messages</h3>
        <button type="button" className="btn btn-quiet" onClick={() => book.reload()} disabled={book.state === 'loading'}>
          <ArrowClockwise size={16} aria-hidden /> Refresh
        </button>
      </div>
      {book.state === 'error' ? (
        <p className="muted">Couldn’t read the guestbook from NEAR testnet. Try Refresh.</p>
      ) : book.messages.length === 0 ? (
        <p className="muted">{book.state === 'loading' ? 'Reading the guestbook…' : 'No messages yet. Be the first.'}</p>
      ) : (
        <ol>
          {book.messages.map((m) => (
            <li key={m.index} data-mine={m.accountId === me ? '' : undefined}>
              <div className="meta">
                <span className="mono" title={m.accountId}>
                  {shortAccount(m.accountId)}
                </span>
                {m.accountId === me ? <span className="you">you</span> : null}
                <time dateTime={new Date(m.timestampMs).toISOString()}>{new Date(m.timestampMs).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>
              </div>
              <p dir="auto">{displayText(m.text)}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * The user's key on NEAR testnet, read before the click: on mount, and again (creating a new account) when the user
 * shows interest in writing. `fresh()` is what a click may sign with at once.
 */
function useNearKey(near: HanaNear, accountId: string, publicKey: string) {
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const last = useRef<{ key: KeyState | null; at: number } | null>(null);
  const preparedAt = useRef(-Infinity);

  const read = useCallback(async () => {
    const key = await readKey(NEAR_TESTNET.rpcUrls, accountId, publicKey);
    last.current = { key, at: Date.now() };
    setState(key ? 'ready' : 'missing');
    return key;
  }, [accountId, publicKey]);

  const ready = useCallback(async () => {
    const key = await readyKey(near, read);
    last.current = { key, at: Date.now() };
    setState('ready');
    return key;
  }, [near, read]);

  const refresh = useCallback(() => {
    last.current = null;
    read().catch(() => setState('error'));
  }, [read]);

  useEffect(refresh, [refresh]);

  return {
    state,
    refresh,
    ready,
    /** The last read, if it found the key and is under a minute old. */
    fresh: (): KeyState | null => (last.current?.key && Date.now() - last.current.at < FRESH_MS ? last.current.key : null),
    /** Focus or typing: read again if the last read is old, and create the account if it isn't on testnet yet. */
    prepare: () => {
      if (Date.now() - preparedAt.current < PREP_GAP_MS || (last.current?.key && Date.now() - last.current.at < FRESH_MS / 2)) return;
      preparedAt.current = Date.now();
      ready().catch(() => {}); // the click reports any failure
    },
  };
}

/** The guestbook's latest messages; `reload(expect)` after a write looks a few times until the new one shows. */
function useGuestbook(guestbook: string | null) {
  const [messages, setMessages] = useState<GuestbookMessage[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const token = useRef(0);

  const reload = useCallback(
    async (expect?: { accountId: string; text: string }) => {
      if (!guestbook) return;
      const mine = ++token.current;
      setState('loading');
      for (let attempt = 0; ; attempt++) {
        try {
          const list = await readGuestbook(NEAR_TESTNET.rpcUrls, guestbook);
          if (mine !== token.current) return;
          if (!expect || attempt >= 3 || list.some((m) => m.accountId === expect.accountId && m.text === expect.text)) {
            setMessages(list);
            setState('ready');
            return;
          }
        } catch {
          if (mine !== token.current) return;
          if (!expect || attempt >= 3) {
            setState('error');
            return;
          }
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    },
    [guestbook],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { messages, state, reload };
}
