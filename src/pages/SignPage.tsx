import { useHana, useWallet } from '@hana-id/react';
import { ArrowSquareOut, CheckCircle, PaperPlaneTilt, Signature, XCircle } from '@phosphor-icons/react';
import { useCallback, useEffect, useState } from 'react';
import type { Hex } from 'viem';
import { BASE_SEPOLIA, STELLAR_TESTNET } from '../hana/config';
import { broadcast, checkPersonalSign, personalSign, prepareSelfTransfer, signTransaction, txHash, type PreparedTx } from '../hana/evm';
import { signStellarMessage } from '../hana/stellar';
import { useProgress } from '../progress';
import { href } from '../route';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';
import { useAction } from '../ui/useAction';
import { CheckInPanel } from './CheckInPanel';

const MESSAGE_CODE = `
const { address, provider } = useWallet('evm');

// In the click, no await before it: Journear's approval
// window opens now and shows the message.
const signature = await provider.request({
  method: 'personal_sign',
  params: [stringToHex(message), address],
});

// Check it yourself (viem):
await verifyMessage({ address, message, signature });`;

const TX_CODE = `
// 1. Before the click: build the transaction
//    (nonce and fees come from your RPC).
const tx = await prepareSelfTransfer(provider, address);

// 2. In the click: Journear decodes it and asks the user.
const signed = await provider.request({
  method: 'eth_signTransaction', params: [tx],
});

// 3. Optional: broadcast it yourself (needs test ETH).
await provider.request({
  method: 'eth_sendRawTransaction', params: [signed],
});
// eth_sendTransaction does all three in one call.`;

const STELLAR_CODE = `
const { signer } = useWallet('stellar'); // hana.stellar

// SEP-53 message signing; approval every time.
const { signedMessage, signerAddress } =
  await signer.signMessage(message);

// Transactions: you build and submit, Journear signs.
await signer.signTransaction(xdr, {
  networkPassphrase: 'Test SDF Network ; September 2015',
});`;

function short(hex: string, n = 10) {
  return hex.length > 2 * n + 3 ? `${hex.slice(0, n + 2)}…${hex.slice(-n)}` : hex;
}

export function SignPage() {
  const { status, client } = useHana();
  const { address, provider } = useWallet('evm');
  const { signer, address: stellarAddress } = useWallet('stellar');
  const { markDone } = useProgress();

  const [message, setMessage] = useState('Sign in to the Journear Passport × Sodax sample');
  const msg = useAction<{ signature: Hex; valid: boolean }>();
  const [stellarMessage, setStellarMessage] = useState('Hello from the Journear Passport × Sodax sample');
  const stellarMsg = useAction<{ signedMessage: string }>();

  const [prepared, setPrepared] = useState<PreparedTx | null>(null);
  const [prepareError, setPrepareError] = useState<unknown>(null);
  const tx = useAction<Hex>();
  const sent = useAction<Hex>();

  const prepare = useCallback(() => {
    if (!provider || !address) return;
    setPrepareError(null);
    prepareSelfTransfer(provider, address).then(setPrepared, setPrepareError);
  }, [provider, address]);

  useEffect(() => {
    if (status === 'logged_in') prepare();
  }, [status, prepare]);

  useEffect(() => {
    if (msg.state.status === 'done' || tx.state.status === 'done' || stellarMsg.state.status === 'done') markDone('sign');
  }, [msg.state.status, tx.state.status, stellarMsg.state.status, markDone]);

  if (status !== 'logged_in' || !provider || !address || !signer) {
    return (
      <>
        <PageHead title="Sign with the user’s approval">Every signature goes through a Journear window the user approves.</PageHead>
        <SignInFirst what="sign" />
      </>
    );
  }

  return (
    <>
      <PageHead title="Sign with the user’s approval">
        Each request opens a Journear window that shows what is being signed, decoded by Journear itself, and waits for the user
        to approve. Call the signing method directly in your click handler so the window can open.
      </PageHead>

      <Panel id="evm-message" title="Sign a message (EVM)" code={MESSAGE_CODE} codeTitle="personal_sign">
        <div className="field">
          <label htmlFor="evm-msg">Message</label>
          <input id="evm-msg" className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={msg.running || !message}
            onClick={() =>
              msg.run(
                personalSign(provider, address, message).then(async (signature) => ({
                  signature,
                  valid: await checkPersonalSign(address, message, signature),
                })),
              )
            }
          >
            <Signature size={18} aria-hidden />
            {msg.running ? 'Waiting for approval' : 'Sign message'}
          </button>
        </div>
        {msg.state.status === 'done' ? (
          <div className="result" data-tone={msg.state.value.valid ? 'good' : undefined}>
            <div className="result-title">
              {msg.state.value.valid ? <CheckCircle size={18} weight="fill" aria-hidden /> : <XCircle size={18} aria-hidden />}
              {msg.state.value.valid ? 'Signed, and the signature checks out' : 'Signed, but the signature did not verify'}
            </div>
            <div className="hexbox">{msg.state.value.signature}</div>
          </div>
        ) : null}
        {msg.state.status === 'error' ? <ErrorNotice error={msg.state.error} title="Not signed." /> : null}
      </Panel>

      <Panel id="evm-tx" title="Sign a transaction on Base Sepolia" code={TX_CODE} codeTitle="eth_signTransaction">
        <p>A transfer of 0 ETH to your own address. Journear signs it; nothing is broadcast unless you choose to.</p>
        {prepared ? (
          <dl className="kv" style={{ marginBottom: 16 }}>
            <dt>Network</dt>
            <dd>{BASE_SEPOLIA.name} ({BASE_SEPOLIA.id})</dd>
            <dt>To</dt>
            <dd className="mono">{short(prepared.to, 6)} (you)</dd>
            <dt>Value</dt>
            <dd>0 ETH</dd>
            <dt>Nonce</dt>
            <dd>{BigInt(prepared.nonce).toString()}</dd>
          </dl>
        ) : prepareError ? (
          <ErrorNotice error={prepareError} title="Couldn’t read nonce and fees from Base Sepolia." />
        ) : (
          <div style={{ marginBottom: 16 }} aria-label="Preparing the transaction">
            <span className="skeleton" style={{ width: '60%' }} />
            <span className="skeleton" style={{ width: '40%', marginTop: 8 }} />
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!prepared || tx.running}
            onClick={() => {
              if (!prepared) return;
              sent.reset();
              tx.run(signTransaction(provider, prepared));
            }}
          >
            <Signature size={18} aria-hidden />
            {tx.running ? 'Waiting for approval' : 'Sign transaction'}
          </button>
          {prepareError ? (
            <button type="button" className="btn btn-secondary" onClick={prepare}>
              Try again
            </button>
          ) : null}
        </div>
        {tx.state.status === 'done' ? (
          <div className="result" data-tone="good">
            <div className="result-title">
              <CheckCircle size={18} weight="fill" aria-hidden /> Signed, not broadcast
            </div>
            <dl className="kv">
              <dt>Hash</dt>
              <dd className="mono">{short(txHash(tx.state.value), 12)}</dd>
              <dt>Signed tx</dt>
              <dd>
                <div className="hexbox">{tx.state.value}</div>
              </dd>
            </dl>
            <div className="actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={sent.running}
                onClick={() => {
                  if (tx.state.status === 'done') sent.run(broadcast(provider, tx.state.value)).then(() => prepare(), () => {});
                }}
              >
                <PaperPlaneTilt size={18} aria-hidden />
                {sent.running ? 'Broadcasting' : 'Broadcast it'}
              </button>
              <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>
                Needs Base Sepolia ETH for gas: get some from a faucet such as{' '}
                <a href="https://docs.base.org/base-chain/tools/network-faucets" target="_blank" rel="noreferrer">
                  Base’s faucet list
                </a>
                .
              </span>
            </div>
            {sent.state.status === 'done' ? (
              <p style={{ margin: '10px 0 0' }}>
                Broadcast.{' '}
                <a href={`${BASE_SEPOLIA.explorer}/tx/${sent.state.value}`} target="_blank" rel="noreferrer">
                  View on Basescan <ArrowSquareOut size={13} aria-hidden />
                </a>
              </p>
            ) : null}
            {sent.state.status === 'error' ? <ErrorNotice error={sent.state.error} title="The RPC refused the transaction." /> : null}
          </div>
        ) : null}
        {tx.state.status === 'error' ? <ErrorNotice error={tx.state.error} title="Not signed." /> : null}
      </Panel>

      <Panel id="stellar-message" title="Sign a message (Stellar)" code={STELLAR_CODE} codeTitle="hana.stellar">
        <div className="field">
          <label htmlFor="xlm-msg">Message</label>
          <input id="xlm-msg" className="input" value={stellarMessage} onChange={(e) => setStellarMessage(e.target.value)} />
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={stellarMsg.running || !stellarMessage}
            onClick={() => stellarMsg.run(signStellarMessage(signer, stellarMessage))}
          >
            <Signature size={18} aria-hidden />
            {stellarMsg.running ? 'Waiting for approval' : 'Sign message'}
          </button>
        </div>
        {stellarMsg.state.status === 'done' ? (
          <div className="result" data-tone="good">
            <div className="result-title">
              <CheckCircle size={18} weight="fill" aria-hidden /> Signed by {short(stellarAddress ?? '', 6)}
            </div>
            <div className="hexbox">{stellarMsg.state.value.signedMessage}</div>
          </div>
        ) : null}
        {stellarMsg.state.status === 'error' ? <ErrorNotice error={stellarMsg.state.error} title="Not signed." /> : null}
        <Notice tone="info">
          <p>
            Network: {STELLAR_TESTNET.networkPassphrase}. A test app’s Journear refuses anything for the public Stellar
            network.
          </p>
        </Notice>
      </Panel>

      {/* Gas-free example: renders nothing unless Journear offers free network fees here (sandbox-dev: never, today). */}
      <CheckInPanel />

      {client?.testApp ? null : (
        <Notice tone="warn">
          <p>This is a live key. This sample is meant for test keys only.</p>
        </Notice>
      )}

      <div className="next">
        <a className="btn btn-primary" href={href('identity')}>
          Next: identity token
        </a>
      </div>
    </>
  );
}
