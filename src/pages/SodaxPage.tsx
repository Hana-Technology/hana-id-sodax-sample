import '../sodax/polyfills'; // first: @sodax/sdk needs a global Buffer in the browser
import { useHana } from '@hana-id/react';
import { ArrowSquareOut, ArrowsLeftRight, CheckCircle, Hammer, PaperPlaneTilt, Signature } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { formatEther, formatUnits, parseEther } from 'viem';
import { BASE_MAINNET, BASE_SEPOLIA } from '../hana/config';
import { describeError } from '../hana/errors';
import { useProgress } from '../progress';
import { baseMainnetProvider, baseSepoliaProvider } from '../sodax/providers';
import { buildSwap, quote, SLIPPAGE_BPS, SWAP_FROM, SWAP_TO, type BuildResult, type QuoteResult } from '../sodax/swap';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { useAction } from '../ui/useAction';

const QUOTE_CODE = `
import { Sodax, ChainKeys } from '@sodax/sdk';

const sodax = new Sodax();
await sodax.config.initialize();

const eth = sodax.config.findSupportedTokenBySymbol(ChainKeys.BASE_MAINNET, 'ETH');
const xlm = sodax.config.findSupportedTokenBySymbol(ChainKeys.STELLAR_MAINNET, 'XLM');

const q = await sodax.swaps.getQuote({
  token_src: eth.address,
  token_src_blockchain_id: ChainKeys.BASE_MAINNET,
  token_dst: xlm.address,
  token_dst_blockchain_id: ChainKeys.STELLAR_MAINNET,
  amount: parseEther('0.002'),
  quote_type: 'exact_input',
});
if (q.ok) q.value.quoted_amount; // XLM, 7 decimals`;

const BUILD_CODE = `
const { addresses } = useHana(); // both of the user's wallets

// raw: true builds the transaction without signing it.
const r = await sodax.swaps.createIntent({
  params: {
    srcChainKey: ChainKeys.BASE_MAINNET,
    dstChainKey: ChainKeys.STELLAR_MAINNET,
    srcAddress: addresses.evm,      // pays ETH on Base
    dstAddress: addresses.stellar,  // receives XLM
    inputToken: eth.address,
    outputToken: xlm.address,
    inputAmount, minOutputAmount, deadline,
    allowPartialFill: false,
    solver: '0x0000000000000000000000000000000000000000',
    data: '0x',
  },
  raw: true,
});
if (r.ok) r.value.tx; // { from, to, value, data }`;

const SIGN_CODE = `
import { createSodaxEvmProvider } from '@hana-id/sodax';

// An IEvmWalletProvider backed by the user's Hana wallet.
// The chain must be in createHana's evm.chains.
const wallet = createSodaxEvmProvider(client, {
  chainId: 8453, rpcUrl: 'https://mainnet.base.org',
});

// In the click: Hana's approval window opens now.
const hash = await wallet.sendTransaction(r.value.tx);

// Or let Sodax drive it end to end (relay + solver):
await sodax.swaps.swap({ params, raw: false, walletProvider: wallet });`;

const TESTNET_CODE = `
// The same adapter, bound to Base Sepolia.
const wallet = createSodaxEvmProvider(client, {
  chainId: 84532, rpcUrl: 'https://sepolia.base.org',
});

const from = await wallet.getWalletAddress();
const hash = await wallet.sendTransaction({
  from, to: from, value: 0n, data: '0x',
});
const receipt = await wallet.waitForTransactionReceipt(hash);`;

function parseAmount(text: string): bigint | null {
  try {
    const v = parseEther(text.trim() as `${number}`);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

function short(hex: string, n = 6) {
  return hex.length > 2 * n + 3 ? `${hex.slice(0, n + 2)}…${hex.slice(-n)}` : hex;
}

export function SodaxPage() {
  const { status, addresses, client } = useHana();
  const { markDone } = useProgress();
  const [amountText, setAmountText] = useState('0.002');
  const amount = parseAmount(amountText);

  const quoteAction = useAction<QuoteResult & { amountIn: bigint }>();
  const buildAction = useAction<BuildResult>();
  const signAction = useAction<string>();
  const testnet = useAction<{ hash: string; status?: string }>();

  // Hana's Sodax providers, one per chain, created once per client.
  const providers = useMemo(() => (client ? { base: baseMainnetProvider(client), sepolia: baseSepoliaProvider(client) } : null), [client]);

  const quoted = quoteAction.state.status === 'done' && quoteAction.state.value.ok ? quoteAction.state.value : null;
  const built = buildAction.state.status === 'done' && buildAction.state.value.ok ? buildAction.state.value.swap : null;

  useEffect(() => {
    if (quoted) markDone('sodax');
  }, [quoted, markDone]);

  const signError = signAction.state.status === 'error' ? signAction.state.error : null;
  const signInfo = signError ? describeError(signError) : null;

  return (
    <>
      <PageHead title="Swap across chains with Sodax">
        Sodax swaps ETH on Base for XLM on Stellar, between the two wallets Hana gave the same user. Sodax runs on
        mainnet only, so this page reads real mainnet quotes and builds a real swap, and Hana’s test key stops at the
        signature.
      </PageHead>

      <Notice tone="warn">
        <p>
          <strong>Mainnet data, test key.</strong> Quotes and the swap transaction come from Sodax’s mainnet. A test app
          (pk_test_) can’t sign for mainnet, so no funds can move from this page. Step 4 shows the same Hana adapter
          sending a real transaction on Base Sepolia.
        </p>
      </Notice>
      <div style={{ height: 20 }} />

      <Panel id="quote" title="Get a quote" code={QUOTE_CODE} codeTitle="Sodax: quote (read-only)">
        <div className="field">
          <label htmlFor="amount">You pay, on Base</label>
          <div className="input-row">
            <input
              id="amount"
              className="input"
              inputMode="decimal"
              value={amountText}
              aria-invalid={amount === null}
              aria-describedby="amount-help"
              onChange={(e) => {
                setAmountText(e.target.value);
                buildAction.reset();
                signAction.reset();
              }}
            />
            <span className="suffix">ETH</span>
          </div>
          <span id="amount-help" className="help">
            {amount === null ? 'Enter an amount above 0, such as 0.002.' : 'Very small amounts may be below the solver’s minimum.'}
          </span>
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={amount === null || quoteAction.running}
            onClick={() => {
              if (amount === null) return;
              buildAction.reset();
              signAction.reset();
              quoteAction.run(quote(amount).then((r) => ({ ...r, amountIn: amount })));
            }}
          >
            <ArrowsLeftRight size={18} aria-hidden />
            {quoteAction.running ? 'Asking Sodax' : 'Get quote'}
          </button>
        </div>
        {quoteAction.running ? (
          <div className="result" aria-label="Loading quote">
            <span className="skeleton" style={{ width: '50%' }} />
          </div>
        ) : null}
        {quoted ? (
          <div className="result" data-tone="good">
            <div className="result-title">
              <CheckCircle size={18} weight="fill" aria-hidden />
              {formatEther(quoted.amountIn)} ETH on Base ≈ {formatUnits(quoted.quotedAmount, 7)} XLM on Stellar
            </div>
            <span style={{ color: 'var(--muted)' }}>
              With {Number(SLIPPAGE_BPS) / 100}% slippage you receive at least{' '}
              {formatUnits((quoted.quotedAmount * (10_000n - SLIPPAGE_BPS)) / 10_000n, 7)} XLM.
            </span>
          </div>
        ) : null}
        {quoteAction.state.status === 'done' && !quoteAction.state.value.ok ? (
          <Notice tone="error">
            <p>
              Sodax couldn’t quote this: {quoteAction.state.value.message} (code {quoteAction.state.value.code}). Try a
              larger amount.
            </p>
          </Notice>
        ) : null}
        {quoteAction.state.status === 'error' ? (
          <Notice tone="error">
            <p>Sodax didn’t answer. Check your connection and try again.</p>
          </Notice>
        ) : null}
      </Panel>

      <Panel id="build" title="Build the swap for this user" code={BUILD_CODE} codeTitle="Sodax: build the intent">
        {status !== 'logged_in' || !addresses ? (
          <p style={{ margin: 0, color: 'var(--ink-soft)' }}>
            Sign in first (step 1): the swap pays from the user’s Hana EVM wallet and pays out to their Hana Stellar wallet.
          </p>
        ) : (
          <>
            <dl className="kv" style={{ marginBottom: 16 }}>
              <dt>From</dt>
              <dd className="mono">{short(addresses.evm)} on Base</dd>
              <dt>To</dt>
              <dd className="mono">{short(addresses.stellar)} on Stellar</dd>
            </dl>
            <div className="actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!quoted || buildAction.running}
                onClick={() => {
                  if (!quoted) return;
                  signAction.reset();
                  buildAction.run(
                    buildSwap({ evmAddress: addresses.evm, stellarAddress: addresses.stellar, amountIn: quoted.amountIn, quoted: quoted.quotedAmount }),
                  );
                }}
              >
                <Hammer size={18} aria-hidden />
                {buildAction.running ? 'Building' : 'Build swap'}
              </button>
              {!quoted ? <span style={{ color: 'var(--muted)', fontSize: 14 }}>Get a quote first.</span> : null}
            </div>
            {built ? (
              <div className="result" data-tone="good">
                <div className="result-title">
                  <CheckCircle size={18} weight="fill" aria-hidden /> Ready to sign
                </div>
                <dl className="kv">
                  <dt>Contract</dt>
                  <dd>
                    <a href={`${BASE_MAINNET.explorer}/address/${built.tx.to}`} target="_blank" rel="noreferrer" className="mono">
                      {short(built.tx.to)} <ArrowSquareOut size={13} aria-hidden />
                    </a>{' '}
                    Sodax asset manager on Base
                  </dd>
                  <dt>Value</dt>
                  <dd>{formatEther(built.tx.value)} ETH</dd>
                  <dt>Call data</dt>
                  <dd>{(built.tx.data.length - 2) / 2} bytes, decoded for the user in Hana’s approval window</dd>
                  <dt>Minimum out</dt>
                  <dd>{formatUnits(built.minOutputAmount, 7)} XLM</dd>
                  <dt>Deadline</dt>
                  <dd>{new Date(Number(built.deadline) * 1000).toLocaleTimeString()}</dd>
                </dl>
              </div>
            ) : null}
            {buildAction.state.status === 'done' && !buildAction.state.value.ok ? (
              <Notice tone="error">
                <p>
                  Sodax couldn’t build the swap: {buildAction.state.value.message} (code {buildAction.state.value.code}).
                </p>
              </Notice>
            ) : null}
            {buildAction.state.status === 'error' ? (
              <Notice tone="error">
                <p>Sodax didn’t answer while building the swap. Try again.</p>
              </Notice>
            ) : null}
          </>
        )}
      </Panel>

      <Panel id="sign" title="Sign it with Hana" code={SIGN_CODE} codeTitle="Hana: the Sodax wallet provider">
        <p>
          The transaction is built before the click, so the click hands it straight to Hana’s Sodax provider and Hana’s
          window can open in that click.
        </p>
        <div className="actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!built || !providers || signAction.running}
            onClick={() => {
              if (!built || !providers) return;
              signAction.run(providers.base.sendTransaction(built.tx));
            }}
          >
            <Signature size={18} aria-hidden />
            {signAction.running ? 'Waiting for Hana' : 'Sign with Hana'}
          </button>
          {!built ? <span style={{ color: 'var(--muted)', fontSize: 14 }}>Build the swap first.</span> : null}
        </div>
        {signInfo?.reason === 'mainnet_not_allowed' ? (
          <Notice tone="info">
            <p>
              <strong>Stopped here, as expected.</strong> Hana refused before signing: this is a test app and the swap is
              on Base mainnet (code <code>{signInfo.rpcCode ?? signInfo.code}</code>, reason <code>mainnet_not_allowed</code>).
            </p>
            <p>
              With a live key, after Hana’s mainnet launch, this same call opens Hana’s approval window and returns the
              transaction hash; Sodax’s relay and solver then deliver the XLM to the user’s Stellar wallet.
            </p>
          </Notice>
        ) : signError ? (
          <ErrorNotice error={signError} title="Not signed." />
        ) : null}
        {signAction.state.status === 'done' ? (
          <Notice tone="good">
            <p>
              Sent: <span className="mono">{signAction.state.value}</span>
            </p>
          </Notice>
        ) : null}
      </Panel>

      <Panel id="testnet" title="The same provider, on testnet" code={TESTNET_CODE} codeTitle="Hana: the provider on Base Sepolia">
        <p>
          What works today: Hana’s Sodax provider bound to {BASE_SEPOLIA.name} sends a 0 ETH transfer to the user’s own
          address and waits for the receipt, the two calls Sodax makes on a spoke chain. It needs a little Base Sepolia
          ETH for gas.
        </p>
        {status !== 'logged_in' || !addresses ? (
          <p style={{ margin: 0, color: 'var(--muted)' }}>Sign in first (step 1).</p>
        ) : (
          <div className="actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!providers || testnet.running}
              onClick={() => {
                if (!providers || !addresses) return;
                const wallet = providers.sepolia;
                const from = addresses.evm as `0x${string}`;
                // sendTransaction opens Hana's window in this click; the receipt wait comes after.
                testnet.run(
                  wallet
                    .sendTransaction({ from, to: from, value: 0n, data: '0x' })
                    .then(async (hash) => ({ hash, status: (await wallet.waitForTransactionReceipt(hash)).status })),
                );
              }}
            >
              <PaperPlaneTilt size={18} aria-hidden />
              {testnet.running ? 'Waiting' : 'Send on Base Sepolia'}
            </button>
          </div>
        )}
        {testnet.state.status === 'done' ? (
          <div className="result" data-tone="good">
            <div className="result-title">
              <CheckCircle size={18} weight="fill" aria-hidden />
              {testnet.state.value.status === '0x1' || testnet.state.value.status === 'success' ? 'Confirmed' : 'Mined'}
            </div>
            <a href={`${BASE_SEPOLIA.explorer}/tx/${testnet.state.value.hash}`} target="_blank" rel="noreferrer" className="mono">
              {short(testnet.state.value.hash, 10)} <ArrowSquareOut size={13} aria-hidden />
            </a>
          </div>
        ) : null}
        {testnet.state.status === 'error' ? <ErrorNotice error={testnet.state.error} title="Not sent." /> : null}
      </Panel>

      <p className="footer-note">
        Swap pair: {SWAP_FROM.symbol} on {SWAP_FROM.chainName} to {SWAP_TO.symbol} on {SWAP_TO.chainName}, both looked up
        from Sodax’s live config with <code>sodax.config.findSupportedTokenBySymbol</code>.
      </p>
    </>
  );
}
