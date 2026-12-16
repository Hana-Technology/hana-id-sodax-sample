// A plain send on Solana devnet and on Sui testnet, from whichever wallet the user connected there in the kit: what a
// partner's own page builds for a transfer. Journear Passport signs exactly this shape on these chains (a plain SOL or
// SUI send to another address, the user paying the fee); the add-on's README has the rest.
//
// The sends use the kit's own Solana and Sui providers: `@solana/wallet-adapter-react` (the connection and the
// connected wallet) and `@mysten/dapp-kit-react` (the client and the connected account), mounted by
// `SodaxWalletProvider` when its config has a Solana or Sui slot (testnets.ts). They are rendered only then.
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, type Connection } from '@solana/web3.js';
import { useCurrentAccount, useCurrentClient, useDAppKit } from '@mysten/dapp-kit-react';
import { fromBase64 } from '@mysten/sui/utils';
import { useEffect, useState } from 'react';
import { log, short } from '../demo/log.ts';
import { SOLANA_ON, SUI_ON } from './testnets.ts';
import { LAMPORTS, MIST, solanaPlainSend, suiPlainSend } from './sends.ts';

type Outcome = { tone: 'good' | 'warn'; text: string; link?: string };

const message = (e: unknown): string => String((e as Error)?.message ?? e);

function Result({ outcome }: { outcome: Outcome | undefined }) {
  if (!outcome) return null;
  return (
    <p className={outcome.tone === 'good' ? 'w-signed' : 'w-problem'}>
      {outcome.text}
      {outcome.link ? (
        <>
          {' '}
          <a href={outcome.link} target="_blank" rel="noreferrer">
            View it
          </a>
        </>
      ) : null}
    </p>
  );
}

/** Keeps a recent blockhash ready, so the click signs at once (the approval window opens in the click). */
function useRecentBlockhash(connection: Connection, on: boolean): string | undefined {
  const [blockhash, setBlockhash] = useState<string>();
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = () =>
      connection.getLatestBlockhash().then(
        r => live && setBlockhash(r.blockhash),
        () => live && setBlockhash(undefined),
      );
    void read();
    const t = setInterval(read, 30_000); // a blockhash lasts about a minute
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [connection, on]);
  return blockhash;
}

function SolanaSend() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  const from = wallet.connected ? wallet.publicKey : null;
  const blockhash = useRecentBlockhash(connection, from !== null);
  if (!from) return <p className="w-hint">Solana devnet: connect a Solana wallet to try a plain send.</p>;

  const send = async () => {
    setOutcome(undefined);
    let recipient: PublicKey;
    try {
      recipient = new PublicKey(to.trim());
    } catch {
      setOutcome({ tone: 'warn', text: 'That isn’t a Solana address.' });
      return;
    }
    if (!blockhash) {
      setOutcome({ tone: 'warn', text: 'Solana devnet didn’t answer yet. Try again in a moment.' });
      return;
    }
    setBusy(true);
    try {
      // In the click: the adapter asks the wallet to sign (Journear's window opens now), then sends it itself.
      const signature = await wallet.sendTransaction(solanaPlainSend({ from, to: recipient, lamports: LAMPORTS, blockhash }), connection);
      setOutcome({ tone: 'good', text: `Sent 0.001 SOL: ${short(signature, 8, 8)}.`, link: `https://explorer.solana.com/tx/${signature}?cluster=devnet` });
      log('widget', `Sent 0.001 SOL on Solana devnet with ${wallet.wallet?.adapter.name ?? 'the wallet'}`, { detail: signature, tone: 'good' });
    } catch (e) {
      setOutcome({ tone: 'warn', text: message(e) });
      log('widget', 'No Solana send', { detail: message(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-field" data-testid="send-solana">
      <label htmlFor="w-sol-to">Send 0.001 SOL on Solana devnet to</label>
      <input id="w-sol-to" className="w-input" value={to} onChange={e => setTo(e.target.value)} placeholder="another Solana address" />
      <button type="button" className="w-btn w-btn-primary w-wide" disabled={busy || to.trim() === ''} onClick={() => void send()}>
        {busy ? 'Waiting for the signature…' : 'Send on Solana devnet'}
      </button>
      <Result outcome={outcome} />
    </div>
  );
}

function SuiSend() {
  const dAppKit = useDAppKit();
  const client = useCurrentClient();
  const account = useCurrentAccount();
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>();
  if (!account) return <p className="w-hint">Sui testnet: connect a Sui wallet to try a plain send.</p>;

  const send = async () => {
    setOutcome(undefined);
    const recipient = to.trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(recipient)) {
      setOutcome({ tone: 'warn', text: 'That isn’t a Sui address (0x and 64 hex digits).' });
      return;
    }
    setBusy(true);
    try {
      // In the click: Journear's window opens as the wallet is asked. Journear Passport's Sui wallet offers no
      // "sign and execute", so the page signs, then executes through the kit's own Sui client. The transaction goes to
      // dapp-kit as JSON: dapp-kit has its own copy of @mysten/sui (a newer 2.x than the kit's), whose Transaction
      // type isn't the app's.
      const transaction = await suiPlainSend({ from: account.address, to: recipient, mist: MIST }).toJSON();
      const { bytes, signature } = await dAppKit.signTransaction({ transaction });
      const result = await client.core.executeTransaction({ transaction: fromBase64(bytes), signatures: [signature] });
      const done = result.Transaction ?? result.FailedTransaction;
      if (result.$kind === 'FailedTransaction') throw new Error(`Sui transaction ${done.digest} failed on chain`);
      setOutcome({ tone: 'good', text: `Sent 0.001 SUI: ${short(done.digest, 8, 8)}.`, link: `https://suiscan.xyz/testnet/tx/${done.digest}` });
      log('widget', 'Sent 0.001 SUI on Sui testnet', { detail: done.digest, tone: 'good' });
    } catch (e) {
      setOutcome({ tone: 'warn', text: message(e) });
      log('widget', 'No Sui send', { detail: message(e), tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="w-field" data-testid="send-sui">
      <label htmlFor="w-sui-to">Send 0.001 SUI on Sui testnet to</label>
      <input id="w-sui-to" className="w-input" value={to} onChange={e => setTo(e.target.value)} placeholder="another Sui address (0x…)" />
      <button type="button" className="w-btn w-btn-primary w-wide" disabled={busy || to.trim() === ''} onClick={() => void send()}>
        {busy ? 'Waiting for the signature…' : 'Send on Sui testnet'}
      </button>
      <Result outcome={outcome} />
    </div>
  );
}

/** The test-network sends, for the chains that are on (nothing at all while both are off). */
export function TestSends() {
  if (!SOLANA_ON && !SUI_ON) return null;
  return (
    <section className="w-sends" aria-label="Plain sends on test networks">
      <p className="w-small">Test networks only: plain sends move test coins, never real funds.</p>
      {SOLANA_ON ? <SolanaSend /> : null}
      {SUI_ON ? <SuiSend /> : null}
    </section>
  );
}
