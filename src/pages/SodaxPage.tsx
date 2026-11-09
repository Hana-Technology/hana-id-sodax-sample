import '../sodax/polyfills'; // first: @sodax/sdk needs a global Buffer in the browser
import { useHana, useMainnetDemo } from '@hana-id/react';
import { ArrowRight, ArrowSquareOut, ArrowsClockwise, CheckCircle, Hammer, PaperPlaneTilt, Signature, WarningCircle } from '@phosphor-icons/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { SODAX_UNAVAILABLE_CODE } from '../sodax/cooldown';
import { useDemoAddresses, type AddressMode } from '../balances/addresses';
import { BalancesPanel } from '../balances/BalancesPanel';
import { formatAmount, formatUsd, parseAmount, shortHex, toInputText } from '../balances/format';
import { EXPLORER_NAMES, txUrl } from '../balances/links';
import { PreviewForm } from '../balances/PreviewForm';
import { amountOf, useBalances, valueOf, type Balances, type WalletAddresses } from '../balances/useBalances';
import { BASE_SEPOLIA } from '../hana/config';
import { describeError, usdNumber } from '../hana/errors';
import { demoAllows, demoRules } from '../hana/mainnetDemo';
import { useProgress } from '../progress';
import { baseMainnetProvider, baseSepoliaProvider, stellarMainnetProvider } from '../sodax/providers';
import {
  buildSwap,
  checkApproval,
  checkBuiltFor,
  quote,
  sendSwap,
  SLIPPAGE_BPS,
  tokenProblems,
  type ApprovalResult,
  type BuildResult,
  type QuoteResult,
  type SwapArgs,
  type SwapPair,
  type SwapWallets,
} from '../sodax/swap';
import {
  amountAfterRefusal,
  amountForUsd,
  checkCap,
  checkHanaCap,
  DEFAULT_TX_CAP_USD,
  GAS_RESERVE,
  hanaFeeMicros,
  hanaMaxAmount,
  hanaPricing,
  hanaValueMicros,
  MAX_HELPER_USD,
  maxAmount,
  SODAX_MIN_USD_HINT,
  SODAX_TOO_LOW_CODE,
  usdValue,
} from '../swap/limits';
import { useSwapTracker, type Tracking } from '../swap/useSwapTracker';
import { CHAIN_NAMES, gasToken, otherChain, tokenById, tokensOn, type DemoChain, type DemoToken } from '../tokens';
import { MainnetDemoStatus, RealFundsWarning, SigningError } from '../ui/MainnetNotices';
import { ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { useAction } from '../ui/useAction';

const QUOTE_CODE = `
import { Sodax, ChainKeys } from '@sodax/sdk';

const sodax = new Sodax();
await sodax.config.initialize();

// Tokens come from Sodax's config (check them against yours).
const eth = sodax.config.findSupportedTokenBySymbol(ChainKeys.BASE_MAINNET, 'ETH');
const usdc = sodax.config.findSupportedTokenBySymbol(ChainKeys.STELLAR_MAINNET, 'USDC');

const q = await sodax.swaps.getQuote({
  token_src: eth.address,
  token_src_blockchain_id: ChainKeys.BASE_MAINNET,
  token_dst: usdc.address,
  token_dst_blockchain_id: ChainKeys.STELLAR_MAINNET,
  amount: parseUnits('0.002', eth.decimals),
  quote_type: 'exact_input',
});
if (q.ok) q.value.quoted_amount;      // USDC, 7 decimals on Stellar
else q.error.detail.code;             // -23: below Sodax's minimum`;

const FLOW_CODE = `
// Before the click: everything slow.
const params = {
  srcChainKey, dstChainKey,              // Base ⇄ Stellar
  srcAddress: addresses.evm,             // or addresses.stellar
  dstAddress: addresses.stellar,         // the same user's other wallet
  inputToken, outputToken, inputAmount,
  minOutputAmount: quoted * 99n / 100n,  // 1% slippage
  deadline, allowPartialFill: false,
  solver: '0x0000000000000000000000000000000000000000', data: '0x',
};
// An ERC-20 on Base needs an allowance first.
const ok = await sodax.swaps.isAllowanceValid({ params, raw: true });
if (ok.ok && !ok.value) approveTx = (await sodax.swaps.approve({ params, raw: true })).value;
const r = await sodax.swaps.createIntent({ params, raw: true });
// r.value: { tx, intent, relayData }

// In the click: Hana's approval window opens now.
const hash = fromBase
  ? await baseWallet.sendTransaction(r.value.tx)          // createSodaxEvmProvider
  : await stellarWallet.signAndSendTransaction(r.value.tx); // createSodaxStellarProvider

// After: hand it to Sodax, then poll until it lands.
await sodax.api.swaps.submitTx({ txHash: hash, srcChainKey,
  walletAddress: params.srcAddress, intent: r.value.intent,
  relayData: r.value.relayData.payload });
await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash: hash });`;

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

/** Digits the amount field and the max helper use, per symbol. */
const INPUT_DECIMALS: Record<string, number> = { ETH: 6, XLM: 4, USDC: 2, EURC: 2 };

function truncate(amount: bigint, t: DemoToken): bigint {
  const keep = Math.min(INPUT_DECIMALS[t.symbol] ?? t.decimals, t.decimals);
  const step = 10n ** BigInt(t.decimals - keep);
  return (amount / step) * step;
}

const DIRECTIONS: { from: DemoChain; label: string }[] = [
  { from: 'base', label: 'Base → Stellar' },
  { from: 'stellar', label: 'Stellar → Base' },
];

/** What the wallet can spend of `t` (gas tokens: before the gas reserve), or undefined while unknown. */
function spendableOf(b: Balances, t: DemoToken): bigint | undefined {
  if (t.kind === 'stellar-native') return valueOf(b.stellar)?.spendableXlm;
  return amountOf({ base: valueOf(b.base), stellar: valueOf(b.stellar) }, t.id);
}

type QuoteState = { key: string; status: 'loading' } | { key: string; status: 'done'; result: QuoteResult; at: Date } | { key: string; status: 'error' };

interface Prepared {
  approval: ApprovalResult;
  build?: BuildResult;
}

export function SodaxPage() {
  const { client, status, addresses: hanaAddresses } = useHana();
  const { addresses, mode } = useDemoAddresses();
  const balances = useBalances(addresses);
  const tracker = useSwapTracker(balances);
  const { markDone } = useProgress();

  const [fromChain, setFromChain] = useState<DemoChain>('base');
  const [fromId, setFromId] = useState('base:ETH');
  const [toId, setToId] = useState('stellar:USDC');
  const [amountText, setAmountText] = useState('0.002');
  const from = tokenById(fromId);
  const to = tokenById(toId);
  const pair: SwapPair = useMemo(() => ({ from, to }), [from, to]);
  const amount = parseAmount(amountText, from.decimals);
  const validAmount = amount !== null && amount > 0n ? amount : null;

  // DEMO_TOKENS against Sodax's live list.
  const [problems, setProblems] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    tokenProblems().then(setProblems, () => setProblems(new Map()));
  }, []);

  // Hana's Sodax providers, one per chain, created once per client.
  const wallets = useMemo<(SwapWallets & { sepolia: ReturnType<typeof baseSepoliaProvider> }) | null>(
    () => (client ? { base: baseMainnetProvider(client), stellar: stellarMainnetProvider(client), sepolia: baseSepoliaProvider(client) } : null),
    [client],
  );

  // A live quote: asked again 600 ms after the pair or the amount last changed.
  const quoteKey = `${fromId}>${toId}:${validAmount ?? ''}`;
  const [q, setQ] = useState<QuoteState | null>(null);
  const [quoteNonce, setQuoteNonce] = useState(0);
  useEffect(() => {
    if (validAmount === null) {
      setQ(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      setQ({ key: quoteKey, status: 'loading' });
      quote(pair, validAmount).then(
        (result) => live && setQ({ key: quoteKey, status: 'done', result, at: new Date() }),
        () => live && setQ({ key: quoteKey, status: 'error' }),
      );
    }, 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quoteKey covers pair and amount
  }, [quoteKey, quoteNonce]);
  const quoted = q?.key === quoteKey && q.status === 'done' && q.result.ok ? q.result.quotedAmount : null;

  useEffect(() => {
    if (quoted !== null) markDone('sodax');
  }, [quoted, markDone]);

  // Hana's mainnet demo for this app: its cap, and whether it signs on the source chain.
  const demoView = useMainnetDemo();
  const rules = demoView.demo ? demoRules(demoView.demo) : null;
  const capUsd = rules?.capUsd ?? DEFAULT_TX_CAP_USD;
  const capText = rules?.capText ?? `$${DEFAULT_TX_CAP_USD}`;
  const signsHere = demoAllows(demoView, from.chain);
  // Hana's own numbers for this asset (hana.mainnetDemo.prices); null when the vault doesn't send them.
  const hana = demoView.demo ? hanaPricing(demoView.demo, from) : null;

  // Prices, cap and minimum.
  const prices = valueOf(balances.prices);
  const fromPrice = prices?.get(from.priceSymbol);
  const toPrice = prices?.get(to.priceSymbol);
  const inputUsd = validAmount === null ? undefined : usdValue(validAmount, from.decimals, fromPrice);
  const outputUsd = quoted === null ? undefined : usdValue(quoted, to.decimals, toPrice);
  // With Hana's prices the page checks what Hana will count; otherwise it estimates with Sodax's oracle.
  const cap = hana ? checkHanaCap(validAmount ?? 0n, hana, inputUsd) : checkCap(inputUsd, outputUsd, capUsd);
  const hanaUsd = hana && validAmount !== null ? Number(hanaValueMicros(validAmount, hana)) / 1e6 : undefined;
  const spendable = spendableOf(balances, from);
  const reserve = from.kind === 'evm-native' || from.kind === 'stellar-native' ? GAS_RESERVE[from.chain] : 0n;
  const max =
    spendable === undefined
      ? null
      : hana
        ? truncate(hanaMaxAmount({ pricing: hana, spendable, gasReserve: reserve }), from)
        : fromPrice !== undefined
          ? truncate(maxAmount({ spendable, decimals: from.decimals, priceUsd: fromPrice, gasReserve: reserve }), from)
          : null;
  const minHint = fromPrice !== undefined ? amountForUsd(SODAX_MIN_USD_HINT, from.decimals, fromPrice) : null;

  // Building and sending.
  const prepare = useAction<Prepared>();
  const approve = useAction<{ hash: string; ok: boolean }>();
  const send = useAction<string>();
  const [expired, setExpired] = useState(false);
  const [ownerProblem, setOwnerProblem] = useState<string | null>(null);
  const sent = tracker.tracking !== null;

  const resetFlow = useCallback(() => {
    prepare.reset();
    approve.reset();
    send.reset();
    setExpired(false);
  }, [prepare, approve, send]);

  // Any change to what is being swapped, or to whose wallets it is for (sign-in, sign-out, another account, leaving
  // the preview), throws away what was built for it.
  const walletKey = `${mode}|${addresses?.evm ?? ''}|${addresses?.stellar ?? ''}`;
  useEffect(() => {
    if (!sent) resetFlow();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on input changes
  }, [quoteKey]);
  useEffect(() => {
    // A swap already sent belongs to the previous wallet: stop tracking it here.
    tracker.reset();
    resetFlow();
    setOwnerProblem(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the wallet changes
  }, [walletKey]);

  const swapArgs: SwapArgs | null =
    addresses && validAmount !== null && quoted !== null
      ? {
          pair,
          srcAddress: from.chain === 'base' ? addresses.evm : addresses.stellar,
          dstAddress: to.chain === 'base' ? addresses.evm : addresses.stellar,
          amountIn: validAmount,
          quoted,
        }
      : null;

  const runPrepare = useCallback(
    (a: SwapArgs) =>
      prepare.run(
        (async (): Promise<Prepared> => {
          // The raw intent doesn't need the allowance to exist; only sending it does.
          const [approval, build] = await Promise.all([checkApproval(a), buildSwap(a)]);
          return { approval, build };
        })(),
      ),
    [prepare],
  );

  // After an approval lands, check the allowance again and build.
  useEffect(() => {
    if (approve.state.status === 'done' && approve.state.value.ok && swapArgs) void runPrepare(swapArgs);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per approval
  }, [approve.state]);

  const prepared = prepare.state.status === 'done' ? prepare.state.value : null;
  const approval = prepared?.approval ?? null;
  const built = prepared?.build?.ok ? prepared.build.swap : null;
  // An ERC-20 input can be sent once its allowance is in place.
  const approvalPending = !!approval?.ok && approval.needed;

  // Start tracking when the source transaction is sent.
  useEffect(() => {
    if (send.state.status !== 'done' || !built || !swapArgs) return;
    tracker.start({ built, srcTxHash: send.state.value, srcAddress: swapArgs.srcAddress, output: to, baseline: tracker.baselineOf(to) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sent swap
  }, [send.state]);

  // What stops the build, in plain words.
  const blockers = swapBlockers({ addresses, mode, balances, from, to, validAmount, spendable, quoted, cap, capText, problems });

  // Hana refused the amount as over its cap: offer Hana's own max, or the amount scaled by Hana's value of it.
  const smallerAmount = (error: unknown): ReactNode => {
    const info = describeError(error);
    const refusedUsd = usdNumber(info.usd);
    const refusedCap = usdNumber(info.capUsd);
    if (info.reason !== 'mainnet_demo_over_cap' || validAmount === null || refusedUsd === null || refusedCap === null) return null;
    const hanaMax = hana ? hanaMaxAmount({ pricing: hana, spendable: validAmount }) : null;
    const next = truncate(amountAfterRefusal({ amount: validAmount, hanaUsd: refusedUsd, capUsd: refusedCap, hanaMax }), from);
    if (next <= 0n) return null;
    return (
      <button type="button" className="btn btn-secondary btn-small" onClick={() => setAmountText(toInputText(next, from.decimals))}>
        Use {formatAmount(next, from.decimals, INPUT_DECIMALS[from.symbol] ?? 4)} {from.symbol} instead
      </button>
    );
  };

  return (
    <>
      <PageHead title="Swap across chains with Sodax">
        Sodax swaps between Base and Stellar, either way, from one of the user’s Hana wallets to the other. Sodax runs on
        mainnet only, so this is a real mainnet swap with real quotes, kept under the per-transaction limit of Hana’s
        mainnet demo.
      </PageHead>

      <RealFundsWarning />
      <MainnetDemoStatus view={demoView} />
      <div style={{ height: 20 }} />

      {mode !== 'hana' ? <PreviewForm /> : null}

      {addresses ? (
        <Panel id="wallet-balances" title={mode === 'preview' ? 'Balances (preview, read-only)' : 'Balances'}>
          <BalancesPanel balances={balances} addresses={addresses} mode={mode} watching={sent ? to.id : null} />
        </Panel>
      ) : null}

      <Panel id="quote" title="Choose the swap" code={QUOTE_CODE} codeTitle="Sodax: quote (read-only)">
        <div className="seg" role="group" aria-label="Direction">
          {DIRECTIONS.map((d) => (
            <button
              key={d.from}
              type="button"
              aria-pressed={fromChain === d.from}
              disabled={sent}
              onClick={() => {
                if (d.from === fromChain) return;
                // Keep the symbols where both chains have them: USDC → USDC becomes USDC ← USDC.
                const newFrom = tokensOn(d.from).find((t) => t.symbol === to.symbol) ?? gasToken(d.from);
                const newTo = tokensOn(otherChain(d.from)).find((t) => t.symbol === from.symbol) ?? gasToken(otherChain(d.from));
                setFromChain(d.from);
                setFromId(newFrom.id);
                setToId(newTo.id);
                setAmountText('');
              }}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="swap-legs">
          <div className="field">
            <label htmlFor="from-token">You pay, on {CHAIN_NAMES[from.chain]}</label>
            <TokenSelect id="from-token" chain={from.chain} value={fromId} problems={problems} disabled={sent} onChange={(id) => (setFromId(id), setAmountText(''))} />
          </div>
          <span className="swap-arrow" aria-hidden>
            <ArrowRight size={18} />
          </span>
          <div className="field">
            <label htmlFor="to-token">You receive, on {CHAIN_NAMES[to.chain]}</label>
            <TokenSelect id="to-token" chain={to.chain} value={toId} problems={problems} disabled={sent} onChange={setToId} />
          </div>
        </div>

        <div className="field">
          <label htmlFor="amount">Amount</label>
          <div className="input-row">
            <input
              id="amount"
              className="input"
              inputMode="decimal"
              autoComplete="off"
              value={amountText}
              disabled={sent}
              aria-invalid={amountText !== '' && validAmount === null}
              aria-describedby="amount-help"
              onChange={(e) => setAmountText(e.target.value)}
            />
            <span className="suffix">{from.symbol}</span>
          </div>
          <div id="amount-help" className="amount-tools">
            <button
              type="button"
              className="linkish"
              disabled={sent || max === null || max === 0n}
              onClick={() => max !== null && setAmountText(toInputText(max, from.decimals))}
              title={
                hana
                  ? `The most Hana’s ${capText} limit lets through at Hana’s prices, keeping back the transaction fee and a small margin for prices moving before you click`
                  : `The most this wallet can send that stays near $${MAX_HELPER_USD}, keeping gas back`
              }
            >
              {hana ? 'Max' : `Max $${MAX_HELPER_USD}`}
            </button>
            {spendable !== undefined ? (
              <span>
                Spendable {formatAmount(spendable, from.decimals, INPUT_DECIMALS[from.symbol] ?? 4)} {from.symbol}
              </span>
            ) : null}
            {inputUsd !== undefined ? <span>≈ {formatUsd(inputUsd)}</span> : null}
            {hana ? (
              <span>
                Hana prices {from.symbol} at {formatUsd(Number(hana.priceMicros) / 1e6)} ({hana.source})
                {hanaUsd !== undefined ? `, so it counts ${formatUsd(hanaUsd)} with the fee` : ''}, limit {capText}
                <span className="muted"> · fee up to {formatUsd(Number(hanaFeeMicros(hana)) / 1e6)}</span>
              </span>
            ) : null}
            {minHint !== null ? (
              <span>
                Sodax minimum ≈ {formatAmount(minHint, from.decimals, INPUT_DECIMALS[from.symbol] ?? 4)} {from.symbol} (about $1)
              </span>
            ) : null}
          </div>
          {amountText !== '' && validAmount === null ? <span className="help">Enter an amount above 0, with at most {from.decimals} decimals.</span> : null}
        </div>

        <QuoteBox q={q?.key === quoteKey ? q : null} pair={pair} amount={validAmount} outputUsd={outputUsd} minHint={minHint} onRefresh={() => setQuoteNonce((n) => n + 1)} />

        {cap.ok === false && cap.reason === 'over_cap' ? (
          <Notice tone="warn">
            <p>
              <strong>
                {hana ? `Hana counts ${formatUsd(cap.usd)}` : `About ${formatUsd(cap.usd)}`}: over Hana’s {capText} limit.
              </strong>{' '}
              Hana’s mainnet demo signs at most {capText} per transaction, fee included. Use “{hana ? 'Max' : `Max $${MAX_HELPER_USD}`}”.
            </p>
          </Notice>
        ) : cap.ok === false && cap.reason === 'no_price' && validAmount !== null && balances.prices.status === 'error' ? (
          <Notice tone="warn">
            <p>Sodax’s price oracle isn’t answering, so the page can’t check Hana’s {capText} limit. Refresh the balances to try again.</p>
          </Notice>
        ) : cap.ok === false && cap.reason === 'below_min' ? (
          <Notice tone="info">
            <p>This is below about $1, Sodax’s usual minimum; the quote will say whether the solver takes it.</p>
          </Notice>
        ) : null}
      </Panel>

      <Panel id="send" title="Build, sign and track" code={FLOW_CODE} codeTitle="Sodax builds, Hana signs, Sodax delivers">
        <p>
          Everything slow happens before the click (the allowance check, building the intent), so the click hands a
          finished transaction to Hana’s Sodax provider and Hana’s window opens in that click.
        </p>
        <ol className="steps">
          <Step n={1} state={quoted !== null ? 'done' : q?.status === 'loading' ? 'now' : 'todo'} title="Quote">
            {quoted !== null ? (
              <>
                {formatAmount(validAmount ?? 0n, from.decimals, 8)} {from.symbol} on {CHAIN_NAMES[from.chain]} ≈ {formatAmount(quoted, to.decimals, 6)}{' '}
                {to.symbol} on {CHAIN_NAMES[to.chain]}
              </>
            ) : (
              'Choose the swap above.'
            )}
          </Step>

          {from.kind === 'erc20' ? (
            <Step
              n={2}
              state={approval?.ok && !approval.needed ? 'done' : approval?.ok && approval.needed ? (approve.state.status === 'error' ? 'error' : 'now') : 'todo'}
              title={`Allow Sodax to move your ${from.symbol}`}
            >
              {approval?.ok && approval.needed ? (
                <>
                  An ERC-20 on Base needs an allowance for Sodax’s asset manager first: one more Hana approval, then the
                  swap.
                  <div className="actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={mode !== 'hana' || !wallets || approve.running}
                      onClick={() => {
                        if (!wallets || !approval.ok || !approval.needed) return;
                        const w = wallets.base;
                        // In the click, before any await.
                        approve.run(
                          w.sendTransaction(approval.tx).then(async (hash) => {
                            const r = await w.waitForTransactionReceipt(hash);
                            return { hash, ok: r.status === 'success' || r.status === '0x1' };
                          }),
                        );
                      }}
                    >
                      <Signature size={18} aria-hidden />
                      {approve.running ? 'Waiting for Hana' : `Approve ${from.symbol}`}
                    </button>
                    {mode !== 'hana' ? <span className="muted small">Sign in to approve.</span> : null}
                  </div>
                  {approve.state.status === 'error' ? (
                    <SigningError error={approve.state.error} chain="base" title="Not approved." action={smallerAmount(approve.state.error)} />
                  ) : null}
                  {approve.state.status === 'done' ? <TxLink chain="base" hash={approve.state.value.hash} label={approve.state.value.ok ? 'Approved' : 'Approval failed'} /> : null}
                </>
              ) : approval?.ok ? (
                'Already allowed.'
              ) : (
                prepared && !prepared.approval.ok ? 'Couldn’t check the allowance (below).' : 'Checked when you build the swap.'
              )}
            </Step>
          ) : null}

          <Step n={from.kind === 'erc20' ? 3 : 2} state={built ? 'done' : prepare.running ? 'now' : prepared && (!prepared.approval.ok || prepared.build?.ok === false) ? 'error' : 'todo'} title="Build the swap intent">
            {built ? (
              <dl className="kv" style={{ marginTop: 6 }}>
                <dt>Sends</dt>
                <dd>
                  {formatAmount(validAmount ?? 0n, from.decimals, 8)} {from.symbol} from {shortHex(swapArgs?.srcAddress ?? '', 6)}
                </dd>
                <dt>To</dt>
                <dd>Sodax’s asset manager on {CHAIN_NAMES[from.chain]}</dd>
                <dt>Receives at least</dt>
                <dd>
                  {formatAmount(built.minOutputAmount, to.decimals, 6)} {to.symbol} at {shortHex(swapArgs?.dstAddress ?? '', 6)} ({Number(SLIPPAGE_BPS) / 100}% slippage)
                </dd>
                <dt>Intent</dt>
                <dd className="mono">{shortHex(built.intentHash, 8)}</dd>
                <dt>Valid until</dt>
                <dd>{new Date(Number(built.deadline) * 1000).toLocaleTimeString()}</dd>
              </dl>
            ) : (
              <>
                {blockers.length ? (
                  <ul className="blockers">
                    {blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                ) : (
                  'Ready to build.'
                )}
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!swapArgs || blockers.length > 0 || prepare.running || sent}
                    onClick={() => swapArgs && void runPrepare(swapArgs)}
                  >
                    <Hammer size={18} aria-hidden />
                    {prepare.running ? 'Building' : 'Build swap'}
                  </button>
                </div>
              </>
            )}
            {prepared && !prepared.approval.ok ? <SodaxProblem what="check the allowance" r={prepared.approval} /> : null}
            {prepared?.build && !prepared.build.ok ? <SodaxProblem what="build the swap" r={prepared.build} /> : null}
            {prepare.state.status === 'error' ? (
              <Notice tone="error">
                <p>Sodax didn’t answer while building the swap. Try again.</p>
              </Notice>
            ) : null}
          </Step>

          <Step
            n={from.kind === 'erc20' ? 4 : 3}
            state={send.state.status === 'done' ? 'done' : send.running ? 'now' : send.state.status === 'error' ? 'error' : built ? 'now' : 'todo'}
            title="Sign and send with Hana"
          >
            {send.state.status === 'done' ? (
              <TxLink chain={from.chain} hash={send.state.value} label={`Sent on ${CHAIN_NAMES[from.chain]}`} />
            ) : (
              <>
                {!built
                  ? 'Build the swap first.'
                  : approvalPending
                    ? `Approve ${from.symbol} first (step 2).`
                    : signsHere === false
                      ? `Hana will refuse this before signing: its mainnet demo doesn’t sign on ${CHAIN_NAMES[from.chain]} for this app.`
                      : `Hana values the transaction (at most ${capText}) and shows it for approval; it then goes out on ${CHAIN_NAMES[from.chain]}.`}
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!built || !wallets || mode !== 'hana' || approvalPending || send.running || sent}
                    onClick={() => {
                      if (!built || !wallets) return;
                      // Only ever send a swap built for the signed-in user's own two wallets.
                      const problem =
                        status === 'logged_in' && hanaAddresses
                          ? checkBuiltFor(built, {
                              srcAddress: built.chain === 'base' ? hanaAddresses.evm : hanaAddresses.stellar,
                              dstAddress: built.dstChain === 'base' ? hanaAddresses.evm : hanaAddresses.stellar,
                            })
                          : 'Sign in to send a swap.';
                      if (problem) {
                        setOwnerProblem(`${problem} Nothing was signed; build the swap again.`);
                        prepare.reset();
                        return;
                      }
                      setOwnerProblem(null);
                      if (Number(built.deadline) * 1000 < Date.now() + 30_000) {
                        setExpired(true);
                        prepare.reset();
                        return;
                      }
                      // In the click, before any await: Hana's approval window opens now.
                      send.run(sendSwap(built, wallets));
                    }}
                  >
                    <PaperPlaneTilt size={18} aria-hidden />
                    {send.running ? 'Waiting for Hana' : 'Swap with Hana'}
                  </button>
                  {mode === 'preview' && built ? <span className="muted small">Preview: built for the previewed addresses, for display. Signing in discards it.</span> : null}
                </div>
                {expired ? <p className="muted small">That intent expired before it was sent. Build it again.</p> : null}
                {ownerProblem ? (
                  <Notice tone="error">
                    <p>{ownerProblem}</p>
                  </Notice>
                ) : null}
              </>
            )}
            {send.state.status === 'error' ? <SigningError error={send.state.error} chain={from.chain} action={smallerAmount(send.state.error)} /> : null}
          </Step>

          <TrackingSteps first={from.kind === 'erc20' ? 5 : 4} tracking={tracker.tracking} to={to} onKeepWatching={tracker.keepWatching} />
        </ol>

        {sent ? (
          <div className="actions" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                tracker.reset();
                resetFlow();
                void balances.refresh();
              }}
            >
              <ArrowsClockwise size={18} aria-hidden />
              New swap
            </button>
          </div>
        ) : null}
      </Panel>

      <TestnetPanel wallets={wallets} addresses={mode === 'hana' ? addresses : null} />

      <p className="footer-note">
        Tokens: ETH, USDC and EURC on Base; XLM, USDC and EURC on Stellar, checked against Sodax’s live config with{' '}
        <code>sodax.config.findSupportedTokenBySymbol</code>
        {problems && problems.size ? `: ${[...problems.values()].join('; ')}` : ''}. USD values: Sodax’s oracle, approximate.{' '}
        {hana ? 'Hana’s limit: Hana’s own prices, above.' : 'Hana’s limit: Hana’s value of the request has the last word.'}
      </p>
    </>
  );
}

function swapBlockers(a: {
  addresses: WalletAddresses | null;
  mode: AddressMode;
  balances: Balances;
  from: DemoToken;
  to: DemoToken;
  validAmount: bigint | null;
  spendable: bigint | undefined;
  quoted: bigint | null;
  cap: ReturnType<typeof checkCap>;
  capText: string;
  problems: Map<string, string> | null;
}): string[] {
  const out: string[] = [];
  if (!a.addresses) out.push('Sign in (step 1), or preview an address above.');
  for (const t of [a.from, a.to]) {
    const p = a.problems?.get(t.id);
    if (p) out.push(p);
  }
  if (a.validAmount === null) out.push('Enter an amount.');
  else if (a.quoted === null) out.push('Waiting for a quote.');
  if (a.cap.ok === false && a.cap.reason === 'over_cap') out.push(`Keep it at or under ${a.capText} (Hana’s limit per transaction).`);
  if (a.cap.ok === false && a.cap.reason === 'no_price') out.push(`Waiting for prices to check Hana’s ${a.capText} limit.`);
  if (a.validAmount !== null && a.spendable !== undefined && a.validAmount > a.spendable) out.push(`That is more ${a.from.symbol} than this wallet can spend.`);
  const st = valueOf(a.balances.stellar);
  if (st && !st.exists) out.push('The Stellar account doesn’t exist yet: send it a few XLM first.');
  if (st?.exists && a.to.kind === 'stellar-asset' && st.balances.get(a.to.id)?.trustline === false)
    out.push(
      a.mode === 'hana'
        ? `Receiving ${a.to.symbol} on Stellar needs a trustline: “Add ${a.to.symbol} trustline” in the balances above.`
        : `This Stellar account has no ${a.to.symbol} trustline, so it can’t receive ${a.to.symbol}.`,
    );
  return out;
}

function TokenSelect(props: { id: string; chain: DemoChain; value: string; problems: Map<string, string> | null; disabled?: boolean; onChange(id: string): void }) {
  return (
    <select id={props.id} className="select" value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)}>
      {tokensOn(props.chain).map((t) => (
        <option key={t.id} value={t.id} disabled={props.problems?.has(t.id)}>
          {t.symbol}
        </option>
      ))}
    </select>
  );
}

function QuoteBox(props: { q: QuoteState | null; pair: SwapPair; amount: bigint | null; outputUsd: number | undefined; minHint: bigint | null; onRefresh(): void }) {
  const { q, pair } = props;
  if (props.amount === null) return null;
  if (!q || q.status === 'loading')
    return (
      <div className="quote-box" aria-label="Loading quote">
        <span className="skeleton" style={{ width: '55%', height: 20 }} />
        <span className="skeleton" style={{ width: '35%' }} />
      </div>
    );
  if (q.status === 'error')
    return (
      <Notice tone="error">
        <p>
          Sodax didn’t answer. Check your connection and{' '}
          <button type="button" className="linkish" onClick={props.onRefresh}>
            try again
          </button>
          .
        </p>
      </Notice>
    );
  if (!q.result.ok && q.result.code === SODAX_UNAVAILABLE_CODE)
    return (
      <Notice tone="warn">
        <p>
          {q.result.message}{' '}
          <button type="button" className="linkish" onClick={props.onRefresh}>
            Try again
          </button>
        </p>
      </Notice>
    );
  if (!q.result.ok) {
    const tooLow = q.result.code === SODAX_TOO_LOW_CODE;
    return (
      <Notice tone={tooLow ? 'warn' : 'error'}>
        <p>
          {tooLow ? (
            <>
              <strong>Below Sodax’s minimum for this pair.</strong> The solver takes about $1 of input or more
              {props.minHint !== null ? ` (≈ ${formatAmount(props.minHint, pair.from.decimals, 6)} ${pair.from.symbol})` : ''}.
            </>
          ) : (
            <>Sodax couldn’t quote this: {q.result.message}</>
          )}{' '}
          (code {q.result.code})
        </p>
      </Notice>
    );
  }
  return (
    <div className="quote-box" aria-live="polite">
      <span className="muted small">You receive about</span>
      <span className="quote-main">
        {formatAmount(q.result.quotedAmount, pair.to.decimals, 6)} {pair.to.symbol}
        {props.outputUsd !== undefined ? <span className="muted small"> ≈ {formatUsd(props.outputUsd)}</span> : null}
      </span>
      <span className="muted small">
        At least {formatAmount((q.result.quotedAmount * (10_000n - SLIPPAGE_BPS)) / 10_000n, pair.to.decimals, 6)} {pair.to.symbol} with{' '}
        {Number(SLIPPAGE_BPS) / 100}% slippage · solver quote at {q.at.toLocaleTimeString()} ·{' '}
        <button type="button" className="linkish" onClick={props.onRefresh}>
          refresh
        </button>
      </span>
    </div>
  );
}

type StepState = 'todo' | 'now' | 'done' | 'error' | 'wait';

function Step({ n, state, title, children }: { n: number; state: StepState; title: string; children?: ReactNode }) {
  return (
    <li data-state={state}>
      <span className="step-icon" aria-hidden>
        {state === 'done' ? <CheckCircle size={16} weight="bold" /> : state === 'error' ? <WarningCircle size={16} weight="bold" /> : n}
      </span>
      <div>
        <div className="step-title">
          {title}
          <span className="visually-hidden"> ({state === 'todo' ? 'not started' : state === 'now' ? 'in progress' : state === 'wait' ? 'waiting' : state})</span>
        </div>
        {children ? <div className="step-body">{children}</div> : null}
      </div>
    </li>
  );
}

function TxLink({ chain, hash, label }: { chain: DemoChain | 'sonic'; hash: string; label: string }) {
  return (
    <span>
      {label}:{' '}
      <a href={txUrl(chain, hash)} target="_blank" rel="noreferrer" className="mono">
        {shortHex(hash, 8)} <ArrowSquareOut size={12} aria-hidden />
      </a>{' '}
      <span className="muted small">({EXPLORER_NAMES[chain]})</span>
    </span>
  );
}

function SodaxProblem({ what, r }: { what: string; r: { ok: false; code: string; message: string } }) {
  return (
    <Notice tone="error">
      <p>
        Sodax couldn’t {what}: {r.message} (code {r.code}).
      </p>
    </Notice>
  );
}

const STAGE_TEXT = {
  relaying: 'Relaying the swap to Sodax’s hub (Sonic)…',
  on_hub: 'On Sodax’s hub; waiting for the solver.',
  solving: 'The solver is filling the swap.',
  solved: 'Filled by the solver; delivering.',
  failed: 'Sodax reports the swap failed.',
} as const;

function TrackingSteps({ first, tracking: t, to, onKeepWatching }: { first: number; tracking: Tracking | null; to: DemoToken; onKeepWatching(): void }) {
  const stage = t?.progress?.stage;
  const delivered = t?.phase === 'delivered';
  const failed = t?.phase === 'failed';
  const handed: StepState = !t ? 'todo' : t.submit.status === 'running' ? 'now' : t.submit.status === 'error' || (t.submit.status === 'done' && !t.submit.result.ok) ? 'error' : 'done';
  const solverState: StepState = !t ? 'todo' : delivered || stage === 'solved' ? 'done' : failed ? 'error' : t.phase === 'settling' || t.phase === 'timed_out' ? 'wait' : 'now';
  return (
    <>
      <Step n={first} state={handed} title="Hand it to Sodax">
        {!t ? (
          'Sodax’s relay takes the sent transaction to its hub.'
        ) : t.submit.status === 'running' ? (
          'Submitting to Sodax…'
        ) : t.submit.status === 'error' ? (
          `Couldn’t reach Sodax: ${t.submit.message}. The status below keeps checking.`
        ) : t.submit.result.ok ? (
          t.submit.result.via === 'backend' ? 'Sodax’s backend took it (it relays and asks the solver).' : 'Relayed from this page (Sodax’s backend didn’t take it).'
        ) : (
          `Sodax didn’t take it: ${t.submit.result.message} (code ${t.submit.result.code}).`
        )}
      </Step>
      <Step n={first + 1} state={solverState} title="Sodax hub and solver">
        {!t ? (
          'The intent is registered on Sodax’s hub chain and a solver fills it.'
        ) : (
          <>
            {stage ? STAGE_TEXT[stage] : 'Waiting for the first status…'}
            {t.progress ? (
              <span className="muted small">
                {' '}
                (status <code>{t.progress.raw}</code> from {t.progress.source === 'none' ? 'nobody yet' : `Sodax’s ${t.progress.source}`})
              </span>
            ) : null}
            {t.progress?.detail ? <div>{t.progress.detail}</div> : null}
            {t.progress?.hubTxHash ? (
              <div>
                <TxLink chain="sonic" hash={t.progress.hubTxHash} label="Intent on the hub" />
              </div>
            ) : null}
          </>
        )}
      </Step>
      <Step n={first + 2} state={delivered ? 'done' : !t ? 'todo' : failed ? 'error' : t.phase === 'watching' ? 'now' : 'wait'} title={`Arrives on ${CHAIN_NAMES[to.chain]}`}>
        {!t ? (
          `The page watches your ${to.symbol} balance on ${CHAIN_NAMES[to.chain]} until it changes.`
        ) : delivered ? (
          <>
            <strong>
              +{formatAmount(t.received ?? 0n, to.decimals, 6)} {to.symbol}
            </strong>{' '}
            arrived ({Math.round((Date.now() - t.startedAt) / 1000)} s after sending). The balances above are updated.
          </>
        ) : t.phase === 'timed_out' ? (
          <>
            Still settling after {Math.round((Date.now() - t.startedAt) / 60_000)} minutes. Cross-chain swaps can take a
            while; the funds are with Sodax, not lost.
            <div className="actions">
              <button type="button" className="btn btn-secondary btn-small" onClick={onKeepWatching}>
                Keep watching
              </button>
            </div>
          </>
        ) : t.phase === 'settling' ? (
          'Still settling: cross-chain swaps usually take a minute or two, sometimes longer. Checking every few seconds.'
        ) : failed ? (
          'Sodax reported a failure; if the intent expired unfilled, Sodax returns the input. Check the links above.'
        ) : (
          `Watching your ${to.symbol} balance…`
        )}
        {t?.deliveryTxHash ? (
          <div>
            <TxLink chain={to.chain} hash={t.deliveryTxHash} label="Delivered" />
          </div>
        ) : null}
      </Step>
    </>
  );
}

function TestnetPanel({ wallets, addresses }: { wallets: { sepolia: ReturnType<typeof baseSepoliaProvider> } | null; addresses: WalletAddresses | null }) {
  const testnet = useAction<{ hash: string; status?: string }>();
  return (
    <Panel id="testnet" title="The same provider, on testnet" code={TESTNET_CODE} codeTitle="Hana: the provider on Base Sepolia">
      <p>
        What works with any test key today: Hana’s Sodax provider bound to {BASE_SEPOLIA.name} sends a 0 ETH transfer to
        the user’s own address and waits for the receipt, the two calls Sodax makes on an EVM spoke. It needs a little
        Base Sepolia ETH for gas.
      </p>
      {!addresses ? (
        <p style={{ margin: 0, color: 'var(--muted)' }}>Sign in first (step 1).</p>
      ) : (
        <div className="actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!wallets || testnet.running}
            onClick={() => {
              if (!wallets) return;
              const wallet = wallets.sepolia;
              const from = addresses.evm as `0x${string}`;
              // sendTransaction opens Hana's window in this click; the receipt wait comes after.
              testnet.run(
                wallet.sendTransaction({ from, to: from, value: 0n, data: '0x' }).then(async (hash) => ({ hash, status: (await wallet.waitForTransactionReceipt(hash)).status })),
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
            {shortHex(testnet.state.value.hash, 10)} <ArrowSquareOut size={13} aria-hidden />
          </a>
        </div>
      ) : null}
      {testnet.state.status === 'error' ? <ErrorNotice error={testnet.state.error} title="Not sent." /> : null}
    </Panel>
  );
}
