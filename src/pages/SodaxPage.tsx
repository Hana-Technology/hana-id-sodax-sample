import '../sodax/polyfills'; // first: @sodax/sdk needs a global Buffer in the browser
import { useHana, useMainnetDemo } from '@hana-id/react';
import type { BridgeLimit } from '@sodax/sdk';
import { ArrowRight, ArrowSquareOut, ArrowsClockwise, CheckCircle, PaperPlaneTilt, Signature, WarningCircle } from '@phosphor-icons/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useDemoAddresses, type AddressMode } from '../balances/addresses';
import { TrustlineAction } from '../balances/BalancesPanel';
import { formatAmount, formatUsd, parseAmount, shortHex, toInputText } from '../sodax/format';
import { EXPLORER_NAMES, txUrl } from '../balances/links';
import { PreviewForm } from '../balances/PreviewForm';
import { addressOn, amountOf, snapshotOf, useBalances, valueOf, type Balances, type WalletAddresses } from '../balances/useBalances';
import { BASE_SEPOLIA } from '../hana/config';
import { describeError, isBusy, maybeSent, usdNumber } from '../hana/errors';
import { closedChains, demoAllows, demoRefusalLine, usdtBridgeOpen } from '../sodax/mainnetDemo';
import { useProgress } from '../progress';
import { bridgeLimit, buildBridge, checkBridgeApproval, checkBridgeBuiltFor, type BridgeBuildResult, type BridgeLimitResult, isBridgeStale } from '../sodax/bridge';
import { SODAX_UNAVAILABLE_CODE, sodaxCooldownLeft } from '../sodax/cooldown';
import { arbitrumMainnetProvider, baseMainnetProvider, baseSepoliaProvider, sonicMainnetProvider, stellarMainnetProvider } from '../sodax/providers';
import {
  buildSwap,
  checkApproval,
  checkBuiltFor,
  evmWallet,
  quote,
  sendApproval,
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
import { ChainPickers } from '../swap/ChainPickers';
import { flowMode, hasFlowChoice, keepChoice, pairKey, pickPay, resetsPair, startPair, type FlowChoice, type FlowMode } from '../swap/flow';
import {
  amountAfterRefusal,
  amountForUsd,
  bridgeOutput,
  GAS_RESERVE,
  hanaMaxAmount,
  hanaPricing,
  limitInToken,
  maxAmount,
  SODAX_MIN_USD_HINT,
  SODAX_TOO_LOW_CODE,
  usdValue,
  withinBridgeLimit,
} from '../sodax/limits';
import { HandOffProblem } from '../swap/HandOff';
import { useQueuedPress } from '../swap/queuedPress';
import { currentJob, follow, forget, handOver, useSent } from '../swap/sent';
import { bridgeStage } from '../swap/tracker';
import { useSwapTracker, type Tracking } from '../swap/useSwapTracker';
import { isOffered, payTokens, receiveTokensFor, USDT_GATE } from '../sodax/routes';
import { CHAIN_NAMES, isGasToken, PAGE_CHAINS, tokenById, type DemoChain, type DemoToken } from '../sodax/tokens';
import { Code } from '../ui/Code';
import { Fold } from '../ui/Fold';
import { MainnetDemoStatus, SigningError, UnknownNotice } from '../ui/MainnetNotices';
import { BusyNotice, ErrorNotice, Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { WalletComing } from '../ui/SignInFirst';
import { useAction } from '../ui/useAction';
import { href } from '../route';

const QUOTE_CODE = `
import './polyfills'; // before @sodax/sdk, which needs Buffer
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

// In the click: Journear's approval window opens now.
const hash = fromBase
  ? await baseWallet.sendTransaction(r.value.tx)          // createSodaxEvmProvider
  : await stellarWallet.signAndSendTransaction(r.value.tx); // createSodaxStellarProvider

// After: hand it to Sodax, then poll until it lands.
await sodax.api.swaps.submitTx({ txHash: hash, srcChainKey,
  walletAddress: params.srcAddress, intent: r.value.intent,
  relayData: r.value.relayData.payload });
await sodax.swaps.getDetailedStatus({ srcChainKey, srcTxHash: hash });`;

const BRIDGE_PICK_CODE = `
// USDC ⇄ USDC only: bridgeable tokens share a vault on Sodax's hub.
const usdcBase = sodax.config.findSupportedTokenBySymbol(ChainKeys.BASE_MAINNET, 'USDC');
const usdcStellar = sodax.config.findSupportedTokenBySymbol(ChainKeys.STELLAR_MAINNET, 'USDC');
sodax.bridge.isBridgeable({ from: usdcBase, to: usdcStellar }); // true

// No quote: it is 1:1 after the decimals change. Only the room is live.
const limit = await sodax.bridge.getBridgeableAmount(usdcBase, usdcStellar);
if (limit.ok) limit.value;            // { amount, decimals, type }: compare at limit.value.decimals`;

const BRIDGE_FLOW_CODE = `
// Before the click: everything slow.
const params = {
  srcChainKey, dstChainKey,              // Base ⇄ Stellar
  srcAddress: addresses.evm,             // or addresses.stellar
  srcToken, dstToken, amount,
  recipient: addresses.stellar,          // the same user's other wallet
};
// USDC on Base needs an allowance first. Never call approve for a Stellar source.
const ok = await sodax.bridge.isAllowanceValid({ params, raw: true });
if (ok.ok && !ok.value) approveTx = (await sodax.bridge.approve({ params, raw: true })).value;
const r = await sodax.bridge.createBridgeIntent({ params, raw: true });
// r.value: { tx, relayData: { address, payload } } (no intent, no deadline)

// In the click: Journear's approval window opens now.
const hash = fromBase
  ? await baseWallet.sendTransaction(r.value.tx)
  : await stellarWallet.signAndSendTransaction(r.value.tx);

// After: hand it to Sodax (the whole relayData), falling back to the relay.
const sent = await sodax.api.bridge.submitTx({ txHash: hash, srcChainKey,
  walletAddress: params.srcAddress, relayData: r.value.relayData });
if (!sent.ok || !sent.value.success) await relayTxAndWaitPacket({ srcTxHash: hash,
  data: r.value.relayData, chainKey: srcChainKey,
  relayerApiEndpoint: sodax.config.relay.relayerApiEndpoint, timeout: 180_000 });

// "executed" means settled on the hub: watch the destination balance for arrival.
await sodax.bridge.getDetailedStatus({ srcChainKey, srcTxHash: hash });`;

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

/** What the wallet can spend of `t` (gas tokens: before the gas reserve), or undefined while unknown. */
function spendableOf(b: Balances, t: DemoToken): bigint | undefined {
  if (t.kind === 'stellar-native') return valueOf(b.stellar)?.spendableXlm;
  return amountOf(snapshotOf(b), t.id);
}

type QuoteState = { key: string; status: 'loading' } | { key: string; status: 'done'; result: QuoteResult; /** From before the sign-in: shown, never built on. */ old?: boolean } | { key: string; status: 'error'; error: unknown };
type LimitState = { key: string; status: 'loading' } | { key: string; status: 'done'; result: BridgeLimitResult } | { key: string; status: 'error' };

type Prepared = { flow: 'swap'; approval: ApprovalResult; build: BuildResult } | { flow: 'bridge'; approval: ApprovalResult; build: BridgeBuildResult };

/** How long a built transaction is kept before the page builds it again: under BRIDGE_TTL_MS and the swap's deadline. */
const REBUILD_MS = 90_000;

/** Runs `fn` once after `ms`; in a hidden tab it waits until the tab shows again. Returns how to stop it. */
function afterMs(ms: number, fn: () => void): () => void {
  const whenShown = () => {
    if (document.hidden) return;
    document.removeEventListener('visibilitychange', whenShown);
    fn();
  };
  const t = setTimeout(() => {
    if (document.hidden) document.addEventListener('visibilitychange', whenShown);
    else fn();
  }, ms);
  return () => {
    clearTimeout(t);
    document.removeEventListener('visibilitychange', whenShown);
  };
}

/** The pair the form opens on; tests pass another. */
const START = { from: 'base:ETH', to: 'stellar:USDC' } as const;

export function SodaxPage({ start = START }: { start?: { from: string; to: string } }) {
  const { client, status, walletLoading, addresses: hanaAddresses } = useHana();
  const { addresses, mode } = useDemoAddresses();
  const balances = useBalances(addresses);
  const tracker = useSwapTracker(balances);
  const { markDone } = useProgress();

  const [fromId, setFromId] = useState<string>(start.from);
  const [toId, setToId] = useState<string>(start.to);
  const [amountText, setAmountText] = useState('0.002');
  const from = tokenById(fromId);
  const to = tokenById(toId);
  const pair: SwapPair = useMemo(() => ({ from, to }), [from, to]);
  const amount = parseAmount(amountText, from.decimals);
  const validAmount = amount !== null && amount > 0n ? amount : null;

  // Bridge or swap: USDC ⇄ USDC starts on Bridge, USDT ⇄ USDT is only ever a bridge, every other pair is a swap, and the
  // choice lasts as long as the pair.
  const pairId = pairKey(from, to);
  const [choice, setChoice] = useState<FlowChoice | null>(null);
  if (keepChoice(choice, pairId) !== choice) setChoice(null);
  const flow = flowMode(from, to, choice);
  const isBridge = flow === 'bridge';
  const noun = isBridge ? 'bridge' : 'swap';

  // DEMO_TOKENS against the config packaged with Sodax's SDK.
  const [problems, setProblems] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    tokenProblems().then(setProblems, () => setProblems(new Map()));
  }, []);

  // Hana's Sodax providers, one per chain, created once per client.
  const wallets = useMemo<(SwapWallets & { sepolia: ReturnType<typeof baseSepoliaProvider> }) | null>(
    () =>
      client
        ? {
            base: baseMainnetProvider(client),
            arbitrum: arbitrumMainnetProvider(client),
            stellar: stellarMainnetProvider(client),
            sonic: sonicMainnetProvider(client),
            sepolia: baseSepoliaProvider(client),
          }
        : null,
    [client],
  );

  // A live quote (swaps only): asked again 600 ms after the pair or the amount last changed.
  const quoteKey = `${flow}:${pairId}:${validAmount ?? ''}`;
  const [q, setQ] = useState<QuoteState | null>(null);
  const [quoteNonce, setQuoteNonce] = useState(0);
  useEffect(() => {
    if (validAmount === null || isBridge) {
      setQ(null);
      return;
    }
    let live = true;
    const unwanted = new AbortController();
    const t = setTimeout(() => {
      // One from before the sign-in stays on the page until the new one is here.
      setQ((was) => (was?.key === quoteKey && was.status === 'done' && was.old ? was : { key: quoteKey, status: 'loading' }));
      quote(pair, validAmount, unwanted.signal).then(
        (result) => live && setQ({ key: quoteKey, status: 'done', result }),
        (error: unknown) => live && setQ({ key: quoteKey, status: 'error', error }),
      );
    }, 600);
    return () => {
      live = false;
      unwanted.abort();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quoteKey covers pair and amount
  }, [quoteKey, quoteNonce]);
  // A bridge has no quote: what it delivers is the amount, 1:1, in the destination's decimals.
  const delivered = isBridge && validAmount !== null ? bridgeOutput(validAmount, from.decimals, to.decimals) : null;
  const shown = isBridge ? delivered : q?.key === quoteKey && q.status === 'done' && q.result.ok ? q.result.quotedAmount : null;
  const quoted = !isBridge && q?.status === 'done' && q.old ? null : shown;

  // How much Sodax can bridge for this pair: read once per pair, and on "refresh".
  const limitKey = isBridge ? pairId : null;
  const [limitState, setLimitState] = useState<LimitState | null>(null);
  const [limitNonce, setLimitNonce] = useState(0);
  useEffect(() => {
    if (limitKey === null) {
      setLimitState(null);
      return;
    }
    let live = true;
    const unwanted = new AbortController();
    const t = setTimeout(() => {
      setLimitState({ key: limitKey, status: 'loading' });
      bridgeLimit(pair, unwanted.signal).then(
        (result) => live && setLimitState({ key: limitKey, status: 'done', result }),
        () => live && setLimitState({ key: limitKey, status: 'error' }),
      );
    }, 600);
    return () => {
      live = false;
      unwanted.abort();
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- limitKey covers the pair and the mode
  }, [limitKey, limitNonce]);
  const limitRead = limitState?.key === limitKey ? limitState : null;
  const limit = limitRead?.status === 'done' && limitRead.result.ok ? limitRead.result.limit : null;

  useEffect(() => {
    if (quoted !== null) markDone('sodax');
  }, [quoted, markDone]);

  // Hana's mainnet demo for this app, and whether it signs on the source chain.
  const demoView = useMainnetDemo();
  const signsHere = demoAllows(demoView, from.chain);
  // The route gates open now: the USDT bridge once Journear lists USDT, read from the SDK (no code change when it does).
  const usdtOpen = usdtBridgeOpen(demoView);
  const open = useMemo(() => (usdtOpen ? [USDT_GATE] : []), [usdtOpen]);
  // The networks Journear's demo doesn't sign on for this app: shown, but not available yet. Read from the SDK too, so one
  // opens by itself once Journear switches it on.
  const closed = closedChains(demoView, PAGE_CHAINS);
  const chains = PAGE_CHAINS.filter((c) => !closed.includes(c));
  // Building and sending.
  const prepare = useAction<Prepared>();
  const approve = useAction<{ hash: string; ok: boolean; resetHash?: string }>();
  const send = useAction<string>();
  // What this wallet last sent, kept outside the page (src/swap/sent.ts): the page may close or reload, or the account
  // change, while Journear's window is open.
  const walletKey = `${mode}|${addresses?.evm ?? ''}|${addresses?.stellar ?? ''}`;
  const job = useSent(walletKey);
  // A page left open shows an old price: a sign-in, or another account, asks for a new one, during render so nothing is
  // built or sent on the old one. The wallet arriving after `walletLoading` keeps the price, and the press made on it.
  const signedIn = mode === 'hana' ? walletKey : walletLoading ? 'loading' : null;
  const [pricedFor, setPricedFor] = useState(signedIn);
  if (signedIn !== pricedFor) {
    setPricedFor(signedIn);
    if (signedIn !== null && pricedFor !== 'loading') {
      setQ((was) => (was?.status === 'done' ? { ...was, old: true } : was));
      setQuoteNonce((n) => n + 1);
    }
  }
  const signing = send.running || job?.status === 'signing';
  const sent = tracker.tracking !== null;
  // The form stays as it was from the click that opens Journear's window until the user starts a new one.
  const locked = sent || approve.running || signing || job !== null;
  // A pair the page no longer offers (the USDT bridge closed again, a network not available) goes back to the start, during render so it never
  // shows; one being tracked, or with Journear's window open (approve or send), stays (Send off) until it is done.
  const offered = isOffered(from, to, chains, open);
  if (resetsPair(offered, tracker.tracking, locked)) {
    // Null when the demo names no two networks with a route: the pair then stays, and the page says it isn't available.
    const back = startPair({ from: tokenById(START.from), to: tokenById(START.to) }, chains, open);
    if (back) {
      setFromId(back.from.id);
      setToId(back.to.id);
      setAmountText('');
    }
  }
  // Hana's own numbers for this asset (hana.mainnetDemo.prices); null when the vault doesn't send them.
  const hana = demoView.demo ? hanaPricing(demoView.demo, from) : null;

  // Prices, "Max" and Sodax's minimum.
  const prices = valueOf(balances.prices);
  const fromPrice = prices?.get(from.priceSymbol);
  const toPrice = prices?.get(to.priceSymbol);
  const inputUsd = validAmount === null ? undefined : usdValue(validAmount, from.decimals, fromPrice);
  const outputUsd = shown === null ? undefined : usdValue(shown, to.decimals, toPrice);
  const spendable = spendableOf(balances, from);
  const reserve = isGasToken(from) ? GAS_RESERVE[from.chain] : 0n;
  const walletMax =
    spendable === undefined
      ? null
      : hana
        ? truncate(hanaMaxAmount({ pricing: hana, spendable, gasReserve: reserve }), from)
        : fromPrice !== undefined
          ? truncate(maxAmount({ spendable, decimals: from.decimals, priceUsd: fromPrice, gasReserve: reserve }), from)
          : null;
  // "Max" never asks for more than Sodax can bridge right now.
  const limitMax = isBridge && limit ? truncate(limitInToken(limit, from.decimals), from) : null;
  const max = walletMax !== null && limitMax !== null && limitMax < walletMax ? limitMax : walletMax;
  const minHint = fromPrice !== undefined ? amountForUsd(SODAX_MIN_USD_HINT, from.decimals, fromPrice) : null;

  const [expired, setExpired] = useState(false);
  const [ownerProblem, setOwnerProblem] = useState<string | null>(null);

  const resetFlow = useCallback(() => {
    prepare.reset();
    approve.reset();
    send.reset();
    setExpired(false);
  }, [prepare, approve, send]);

  // Any change to what is being swapped, or to whose wallets it is for (sign-in, sign-out, another account, leaving
  // the preview), throws away what was built for it.
  useEffect(() => {
    if (!locked) resetFlow();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on input changes
  }, [quoteKey]);
  useEffect(() => {
    // A swap already sent belongs to the previous wallet: stop tracking it here.
    tracker.reset();
    resetFlow();
    setOwnerProblem(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the wallet changes
  }, [walletKey]);
  // The form shows what was sent, also when that was before a reload or in another tab.
  useEffect(() => {
    if (!job) return;
    const { form } = job;
    setFromId(form.fromId);
    setToId(form.toId);
    setAmountText(form.amountText);
    setChoice({ pair: pairKey(tokenById(form.fromId), tokenById(form.toId)), mode: form.flow });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sent swap
  }, [job?.id]);

  const swapArgs: SwapArgs | null =
    addresses && validAmount !== null && quoted !== null
      ? {
          pair,
          srcAddress: addressOn(from.chain, addresses),
          dstAddress: addressOn(to.chain, addresses),
          amountIn: validAmount,
          quoted,
        }
      : null;

  const runPrepare = useCallback(
    (a: SwapArgs, mode: FlowMode) =>
      prepare.run(
        (async (): Promise<Prepared> => {
          // The raw transaction doesn't need the allowance to exist; only sending it does.
          if (mode === 'bridge') {
            const [approval, build] = await Promise.all([checkBridgeApproval(a), buildBridge(a)]);
            return { flow: 'bridge', approval, build };
          }
          const [approval, build] = await Promise.all([checkApproval(a), buildSwap(a)]);
          return { flow: 'swap', approval, build };
        })(),
      ),
    [prepare],
  );

  // After an approval lands, check the allowance again and build.
  useEffect(() => {
    if (approve.state.status === 'done' && approve.state.value.ok && swapArgs) void runPrepare(swapArgs, flow);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per approval
  }, [approve.state]);

  const prepared = prepare.state.status === 'done' ? prepare.state.value : null;
  const approval = prepared?.approval ?? null;
  const builtSwap = prepared?.flow === 'swap' && prepared.build.ok ? prepared.build.swap : null;
  const builtBridge = prepared?.flow === 'bridge' && prepared.build.ok ? prepared.build.bridge : null;
  const built = builtSwap ?? builtBridge;
  // An ERC-20 input can be sent once its allowance is in place.
  const approvalPending = !!approval?.ok && approval.needed;

  // Builds again from a new quote: a built transaction only stays good for a few minutes.
  const rebuild = useCallback(() => {
    if (!isBridge) {
      setQ(null);
      setQuoteNonce((n) => n + 1);
    }
    prepare.reset();
    approve.reset();
  }, [isBridge, prepare.reset, approve.reset]);
  // Kept fresh while the page sits open, so a click later doesn't meet an old one.
  const waiting = built !== null && mode === 'hana' && !locked && signsHere !== false;
  useEffect(() => {
    if (waiting) return afterMs(REBUILD_MS, rebuild);
  }, [waiting, built, rebuild]);

  // While Sodax is paused, the price or the bridge limit is asked again once when the pause ends.
  const read = isBridge ? limitRead : q?.key === quoteKey ? q : null;
  const paused = !locked && read?.status === 'done' && !read.result.ok && read.result.code === SODAX_UNAVAILABLE_CODE;
  useEffect(() => {
    if (paused) return afterMs(sodaxCooldownLeft(), () => (isBridge ? setLimitNonce : setQuoteNonce)((n) => n + 1));
  }, [paused, read, isBridge]);

  // Follow the transaction once it is sent, or when the page opens again on one.
  useEffect(() => {
    if (job?.status !== 'sent') return;
    tracker.start(job.args);
    handOver(job);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per sent swap
  }, [job]);
  // Only the transaction that arrived is forgotten: right after a change of account the tracker still shows the old one's.
  const arrived = tracker.tracking?.phase === 'delivered' && job?.status === 'sent' && job.args.srcTxHash === tracker.tracking.srcTxHash;
  useEffect(() => {
    if (arrived) forget(job);
  }, [arrived, job]);

  // The wallet may have been funded, or used elsewhere, while the tab was in the background.
  const { refresh } = balances;
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);

  const startNew = () => {
    if (job) forget(job);
    setAmountText('');
    tracker.reset();
    resetFlow();
    void balances.refresh();
  };

  const tooLow = q?.key === quoteKey && q.status === 'done' && !q.result.ok && q.result.code === SODAX_TOO_LOW_CODE;
  const amountProblem = amountLine({ amountText, validAmount, from, to, spendable, quoted, limit, tooLow, minHint });
  const needsTrustline = mode === 'hana' && missingTrustline(balances, to);
  const blockers = swapBlockers({ balances, mode, from, to, offered, problems });
  // Everything the transaction needs is known, the wallet's balances included.
  const ready = swapArgs !== null && blockers.length === 0 && amountProblem === null && (!isBridge || limit !== null) && balancesKnown(balances, [from.chain, to.chain]);

  // Build in the background as soon as it can be built, so the click only has to sign. A bridge has no quote to wait
  // for, so it waits for the typing to pause. A failed build stays failed until "Try again" or another amount.
  const idle = prepare.state.status === 'idle' && !locked;
  useEffect(() => {
    if (!ready || !idle || !swapArgs) return;
    const t = setTimeout(() => void runPrepare(swapArgs, flow).catch(() => {}), isBridge ? 600 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quoteKey and quoted cover the pair, the amount and the quote
  }, [ready, idle, quoteKey, quoted, walletKey]);
  // The approval may have gone through all the same: check the allowance before asking for it again.
  const approveUnsure = approve.state.status === 'error' && maybeSent(approve.state.error);
  const prepareFailed = prepare.state.status === 'error' || (prepared !== null && (!prepared.approval.ok || !prepared.build.ok));

  // Sends what was built. From a click, or from a press made while the wallet was still on its way.
  const sendNow = (): Promise<string> | undefined => {
    if (!built || !wallets || !swapArgs || currentJob(walletKey)) return;
    // Only ever send what was built for the signed-in user's own two wallets.
    const owner = hanaAddresses && {
      srcAddress: addressOn(built.chain, hanaAddresses),
      dstAddress: addressOn(built.dstChain, hanaAddresses),
    };
    const problem =
      status === 'logged_in' && owner
        ? builtBridge
          ? checkBridgeBuiltFor(builtBridge, owner)
          : builtSwap && checkBuiltFor(builtSwap, owner)
        : `Sign in to send a ${noun}.`;
    if (problem) {
      setOwnerProblem(`${problem} Nothing was signed. Try again.`);
      prepare.reset();
      return;
    }
    setOwnerProblem(null);
    setExpired(false);
    if ((builtSwap && Number(builtSwap.deadline) * 1000 < Date.now() + 30_000) || (builtBridge && isBridgeStale(builtBridge))) {
      setExpired(true);
      rebuild();
      return;
    }
    // In the click, before any await: Hana's approval window opens now.
    const sending = send.run(sendSwap(built, wallets));
    // The destination balance before the swap, read afresh: what arrives is counted from it.
    let before = tracker.baselineOf(to);
    void balances.refresh().then((s) => (before = amountOf(s, to.id) ?? before));
    const { srcAddress } = swapArgs;
    follow(walletKey, { fromId, toId, amountText, flow }, sending, (srcTxHash) => {
      const common = { srcTxHash, srcAddress, output: to, baseline: before };
      return builtBridge ? { flow: 'bridge', built: builtBridge, ...common } : { flow: 'swap', built: builtSwap!, ...common };
    });
    return sending;
  };
  const canSend = built !== null && wallets !== null && ready && !approvalPending && !locked && offered && signsHere !== false;
  // Signed in, the wallet a few seconds behind: the button works all the same. The transaction needs the real address, so
  // it is built once the wallet is there, and the press then goes on by itself (src/swap/queuedPress.ts).
  const early = mode !== 'hana' && walletLoading;
  const canQueue = client !== null && quoted !== null && (!isBridge || limit !== null) && blockers.length === 0 && amountProblem === null && !locked && signsHere !== false;
  const { queued, queue } = useQueuedPress({
    form: `${quoteKey}:${quoted ?? ''}:${amountText}`,
    wallet: mode === 'hana' ? walletKey : null,
    walletLoading,
    blocked: blockers.length > 0 || amountProblem !== null || locked || signsHere === false || approvalPending || prepareFailed,
    send: canSend ? sendNow : null,
    onLate: () => setExpired(true),
  });
  const pressMain = () => {
    if (!early) return void sendNow();
    if (!client) return;
    setOwnerProblem(null);
    setExpired(false);
    // In the click: Journear's window opens now and says "Almost ready…". Not for a token that asks for an approval
    // first: the page shows that button next, and a window would open only to close again.
    queue(() => (from.kind === 'erc20' ? { cancel: () => {} } : client.prepareApproval()));
  };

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
      <SmallButton onClick={() => setAmountText(toInputText(next, from.decimals))}>
        Use {formatAmount(next, from.decimals, INPUT_DECIMALS[from.symbol] ?? 4)} {from.symbol} instead
      </SmallButton>
    );
  };

  return (
    <>
      <PageHead title="Swap across chains with Sodax">Pick what you pay and what you get. It arrives in your own wallet.</PageHead>

      <MainnetDemoStatus view={demoView} />

      <Panel id="swap" locked={sent} title={isBridge ? 'Bridge' : 'Swap'}>
        <ChainPickers
          pair={pair}
          open={open}
          closed={closed}
          disabled={locked}
          onPick={(p) => {
            setFromId(p.from.id);
            setToId(p.to.id);
            setAmountText('');
          }}
        />

        <div className="swap-legs">
          <div className="field">
            <label htmlFor="from-token">You pay, on {CHAIN_NAMES[from.chain]}</label>
            <TokenSelect
              id="from-token"
              tokens={payTokens(from.chain, to.chain, PAGE_CHAINS, open)}
              value={fromId}
              problems={problems}
              disabled={locked}
              onChange={(id) => {
                const p = pickPay(pair, tokenById(id), PAGE_CHAINS, open);
                setFromId(p.from.id);
                setToId(p.to.id);
                setAmountText('');
              }}
            />
          </div>
          <span className="swap-arrow" aria-hidden>
            <ArrowRight size={18} />
          </span>
          <div className="field">
            <label htmlFor="to-token">You receive, on {CHAIN_NAMES[to.chain]}</label>
            <TokenSelect id="to-token" tokens={receiveTokensFor(from, to.chain, PAGE_CHAINS, open)} value={toId} problems={problems} disabled={locked} onChange={setToId} />
          </div>
        </div>

        {hasFlowChoice(from, to) ? (
          <div className="seg flow-switch" role="group" aria-label="Bridge or swap">
            {(['bridge', 'swap'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={flow === m} disabled={locked} onClick={() => setChoice({ pair: pairId, mode: m })}>
                {m === 'bridge' ? 'Bridge' : 'Swap'}
              </button>
            ))}
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="amount">Amount</label>
          <div className="input-row">
            <input
              id="amount"
              className="input"
              inputMode="decimal"
              autoComplete="off"
              value={amountText}
              disabled={locked}
              aria-invalid={amountProblem !== null}
              aria-describedby="amount-help"
              onChange={(e) => setAmountText(e.target.value)}
            />
            <span className="suffix">{from.symbol}</span>
          </div>
          <div id="amount-help" className="amount-tools">
            {addresses ? (
              <button type="button" className="linkish" disabled={locked || max === null || max === 0n} onClick={() => max !== null && setAmountText(toInputText(max, from.decimals))}>
                Max
              </button>
            ) : null}
            {spendable !== undefined ? (
              <span>
                Balance {formatAmount(spendable, from.decimals, INPUT_DECIMALS[from.symbol] ?? 4)} {from.symbol}
              </span>
            ) : addresses && balances[from.chain as 'base' | 'arbitrum' | 'sonic' | 'stellar'].status === 'error' ? (
              <span>
                Couldn’t read your balance.{' '}
                <button type="button" className="linkish" onClick={() => void balances.refresh()}>
                  Try again
                </button>
              </span>
            ) : null}
            {inputUsd !== undefined ? <span>≈ {formatUsd(inputUsd)}</span> : null}
          </div>
          {amountProblem && !locked ? (
            <span className="field-error" role="alert">
              {amountProblem}
            </span>
          ) : null}
        </div>

        {isBridge ? (
          <BridgeBox to={to} delivered={delivered} read={limitRead} onRefresh={() => setLimitNonce((n) => n + 1)} />
        ) : tooLow ? null : (
          <QuoteBox q={q?.key === quoteKey ? q : null} pair={pair} amount={validAmount} outputUsd={outputUsd} onRefresh={() => setQuoteNonce((n) => n + 1)} />
        )}

        {sent ? null : (
          <>
            {blockers.length ? (
              <ul className="blockers">
                {blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : null}
            {needsTrustline && addresses ? (
              <div className="actions">
                <TrustlineAction token={to} stellar={valueOf(balances.stellar)} address={addresses.stellar} mode={mode} onChanged={() => void balances.refresh()} />
              </div>
            ) : null}
            {signsHere === false && demoView.demo ? <p>{demoRefusalLine(from.chain)}</p> : null}
            <div className="actions">
              {approval?.ok && approval.needed && mode === 'hana' && signsHere !== false && !approveUnsure ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!wallets || !ready || approve.running}
                  onClick={() => {
                    if (!wallets || !approval.ok || !approval.needed) return;
                    // In the click, before any await: the first Journear window opens now.
                    approve.run(sendApproval(approval, evmWallet(from.chain, wallets)));
                  }}
                >
                  <Signature size={18} aria-hidden />
                  {approve.running ? 'Waiting for Journear' : `Approve ${from.symbol}`}
                </button>
              ) : null}
              {job?.status === 'unsure' || job?.status === 'unknown' ? null : mode === 'hana' || walletLoading ? (
                <button
                  type="button"
                  className={`btn ${approvalPending ? 'btn-secondary' : 'btn-primary'}`}
                  disabled={queued || !(early ? canQueue : canSend)}
                  onClick={pressMain}
                >
                  <PaperPlaneTilt size={18} aria-hidden />
                  {signing ? 'Waiting for Journear' : queued || (ready && prepare.running) ? 'Getting ready' : isBridge ? 'Bridge' : 'Swap'}
                </button>
              ) : (
                <a className="btn btn-primary" href={href('connect')}>
                  Sign in to {noun}
                </a>
              )}
            </div>
            {approval?.ok && approval.needed && approval.resetTx && mode === 'hana' ? <p className="muted small">Journear asks you twice for this one.</p> : null}
            {approve.state.status === 'error' ? (
              <SigningError error={approve.state.error} chain={from.chain} title="Not approved." account={addresses?.evm} action={approveUnsure ? <SmallButton onClick={rebuild}>Check again</SmallButton> : smallerAmount(approve.state.error)} />
            ) : null}
            {approve.state.status === 'done' && !approve.state.value.ok ? (
              <Notice tone="error">
                <p>
                  <TxLink chain={from.chain} hash={approve.state.value.hash} label="Approval failed" />
                </p>
              </Notice>
            ) : null}
            {prepareFailed ? <PrepareProblem noun={noun} prepared={prepared} onRetry={rebuild} /> : null}
            {expired ? (
              <Notice tone="info">
                <p>That took too long, so nothing was signed. Press {isBridge ? 'Bridge' : 'Swap'} again.</p>
              </Notice>
            ) : null}
            {ownerProblem ? (
              <Notice tone="error">
                <p>{ownerProblem}</p>
              </Notice>
            ) : null}
            {job?.status === 'unknown' ? (
              <UnknownNotice noun={noun} chain={from.chain} account={addresses ? addressOn(from.chain, addresses) : undefined} action={<SmallButton onClick={startNew}>New {noun}</SmallButton>} />
            ) : job?.status === 'unsure' ? (
              <SigningError error={job.error} chain={from.chain} account={addresses ? addressOn(from.chain, addresses) : undefined} action={<SmallButton onClick={startNew}>New {noun}</SmallButton>} />
            ) : send.state.status === 'error' && !maybeSent(send.state.error) ? <SigningError error={send.state.error} chain={from.chain} flow={flow} symbol={from.symbol} action={smallerAmount(send.state.error)} /> : null}
          </>
        )}
      </Panel>

      {tracker.tracking ? (
        <Panel id="progress" title="Progress">
          <TrackingSteps tracking={tracker.tracking} from={from} to={to} onKeepWatching={tracker.keepWatching} />
          <div className="actions" style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-secondary" onClick={startNew}>
              <ArrowsClockwise size={18} aria-hidden />
              New {noun}
            </button>
          </div>
        </Panel>
      ) : null}

      {mode !== 'hana' && !walletLoading ? <PreviewForm /> : null}

      <Fold summary="For developers" className="fold-section">
        <Code code={isBridge ? BRIDGE_PICK_CODE : QUOTE_CODE} title={isBridge ? 'Sodax: can it bridge, and how much (read-only)' : 'Sodax: quote (read-only)'} />
        <Code code={isBridge ? BRIDGE_FLOW_CODE : FLOW_CODE} title="Sodax builds, Journear signs, Sodax delivers" />
        {built && swapArgs ? (
          <Panel id="transaction" title="The transaction">
            <dl className="kv">
              <dt>Sends</dt>
              <dd>
                {formatAmount(swapArgs.amountIn, from.decimals, from.decimals)} {from.symbol} from {shortHex(swapArgs.srcAddress, 6)}
              </dd>
              <dt>{builtBridge ? 'Receives exactly' : 'Receives at least'}</dt>
              <dd>
                {formatAmount(builtBridge ? builtBridge.delivered : (builtSwap?.minOutputAmount ?? 0n), to.decimals, to.decimals)} {to.symbol} at {shortHex(swapArgs.dstAddress, 6)}
                {builtSwap ? ` (${Number(SLIPPAGE_BPS) / 100}% slippage)` : ''}
              </dd>
              {builtBridge ? (
                <>
                  <dt>Hub wallet</dt>
                  <dd className="mono">{shortHex(builtBridge.relayData.address, 8)}</dd>
                </>
              ) : builtSwap ? (
                <>
                  <dt>Intent</dt>
                  <dd className="mono">{shortHex(builtSwap.intentHash, 8)}</dd>
                  <dt>Valid until</dt>
                  <dd>{new Date(Number(builtSwap.deadline) * 1000).toLocaleTimeString()}</dd>
                </>
              ) : null}
            </dl>
          </Panel>
        ) : null}
        <TestnetPanel wallets={wallets} addresses={mode === 'hana' ? addresses : null} loading={walletLoading} />
      </Fold>
    </>
  );
}

/** Whether the balances on these chains have been read (or couldn't be): a build before that may fail for nothing. */
function balancesKnown(b: Balances, chains: DemoChain[]): boolean {
  return chains.every((c) => c === 'solana' || c === 'sui' || b[c].status !== 'loading' || b[c].last !== undefined);
}

/** The short line under the amount, only when something is wrong with it. */
function amountLine(a: {
  amountText: string;
  validAmount: bigint | null;
  from: DemoToken;
  to: DemoToken;
  spendable: bigint | undefined;
  quoted: bigint | null;
  limit: BridgeLimit | null;
  tooLow: boolean;
  minHint: bigint | null;
}): string | null {
  const shown = (v: bigint) => `${formatAmount(v, a.from.decimals, INPUT_DECIMALS[a.from.symbol] ?? 4)} ${a.from.symbol}`;
  if (a.validAmount === null) return a.amountText === '' ? null : `Enter an amount above 0, with at most ${a.from.decimals} decimals.`;
  if (a.spendable !== undefined && a.validAmount > a.spendable) return `You only have ${shown(a.spendable)}.`;
  if (a.tooLow) return `Sodax’s minimum is about $1${a.minHint !== null ? ` (${shown(a.minHint)})` : ''}.`;
  if (a.limit && !withinBridgeLimit(a.validAmount, a.from.decimals, a.limit)) return `Sodax can bridge up to ${shown(limitInToken(a.limit, a.from.decimals))} right now.`;
  if (a.quoted === 0n) return 'That’s too small to bridge.';
  return null;
}

/** What the user has to do first, in plain words. */
function swapBlockers(a: { balances: Balances; mode: AddressMode; from: DemoToken; to: DemoToken; offered: boolean; problems: Map<string, string> | null }): string[] {
  const out: string[] = [];
  if (!a.offered) out.push('This pair isn’t available right now. Pick another.');
  for (const t of [a.from, a.to]) {
    const p = a.problems?.get(t.id);
    if (p) out.push(p);
  }
  if (a.mode === 'none' || (a.from.chain !== 'stellar' && a.to.chain !== 'stellar')) return out;
  const st = valueOf(a.balances.stellar);
  if (st && !st.exists) out.push('Send a few XLM to your Stellar address first.');
  if (missingTrustline(a.balances, a.to)) out.push(`Add ${a.to.symbol} to your Stellar wallet first.`);
  return out;
}

const missingTrustline = (b: Balances, t: DemoToken): boolean => {
  const st = valueOf(b.stellar);
  return !!st?.exists && t.kind === 'stellar-asset' && st.balances.get(t.id)?.trustline === false;
};

function TokenSelect(props: { id: string; tokens: DemoToken[]; value: string; problems: Map<string, string> | null; disabled?: boolean; onChange(id: string): void }) {
  return (
    <select id={props.id} className="select" value={props.value} disabled={props.disabled} onChange={(e) => props.onChange(e.target.value)}>
      {props.tokens.map((t) => (
        <option key={t.id} value={t.id} disabled={props.problems?.has(t.id)}>
          {t.symbol}
        </option>
      ))}
    </select>
  );
}

const SmallButton = ({ onClick, children }: { onClick(): void; children: ReactNode }) => (
  <button type="button" className="btn btn-secondary btn-small" onClick={onClick}>
    {children}
  </button>
);

const TryAgain = ({ onClick }: { onClick(): void }) => (
  <button type="button" className="linkish" onClick={onClick}>
    Try again
  </button>
);

function QuoteBox(props: { q: QuoteState | null; pair: SwapPair; amount: bigint | null; outputUsd: number | undefined; onRefresh(): void }) {
  const { q, pair } = props;
  if (props.amount === null) return null;
  if (!q || q.status === 'loading')
    return (
      <div className="quote-box" aria-label="Loading quote">
        <span className="skeleton" style={{ width: '35%' }} />
        <span className="skeleton" style={{ width: '55%', height: 20 }} />
      </div>
    );
  if (q.status === 'error') return <SodaxProblem what="answer" error={q.error} asksAgain onRetry={props.onRefresh} />;
  // Includes the page's own pause after Sodax failed (src/sodax/cooldown.ts).
  if (!q.result.ok) return <SodaxProblem what="quote this" error={q.result} asksAgain onRetry={props.onRefresh} />;
  return (
    <div className="quote-box" aria-live="polite">
      <span className="muted small">You receive about</span>
      <span className="quote-main">
        {formatAmount(q.result.quotedAmount, pair.to.decimals, 6)} {pair.to.symbol}
        {props.outputUsd !== undefined ? <span className="muted small"> ≈ {formatUsd(props.outputUsd)}</span> : null}
      </span>
    </div>
  );
}

function BridgeBox({ to, delivered, read, onRefresh }: { to: DemoToken; delivered: bigint | null; read: LimitState | null; onRefresh(): void }) {
  const failed = read?.status === 'error' ? null : read?.status === 'done' && !read.result.ok ? read.result : undefined;
  return (
    <>
      {delivered !== null ? (
        <div className="quote-box" aria-live="polite">
          <span className="muted small">You receive</span>
          <span className="quote-main">
            {formatAmount(delivered, to.decimals, to.decimals)} {to.symbol}
          </span>
        </div>
      ) : null}
      {failed !== undefined ? <SodaxProblem what="answer" error={failed} asksAgain onRetry={onRefresh} /> : null}
    </>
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

function TxLink({ chain, hash, label }: { chain: DemoChain; hash: string; label: string }) {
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

/**
 * A Sodax failure in one line with a manual retry; Sodax's own words and code are folded. `asksAgain`: the page asks
 * again by itself when Sodax's pause ends (a price, the bridge limit), which it never does for a build.
 */
function SodaxProblem({ what, error, asksAgain = false, onRetry }: { what: string; error: unknown; asksAgain?: boolean; onRetry(): void }) {
  const e = (error ?? {}) as { message?: unknown; code?: unknown };
  const detail = typeof e.message === 'string' ? `${e.message}${typeof e.code === 'string' ? ` (code ${e.code})` : ''}` : null;
  const paused = e.code === SODAX_UNAVAILABLE_CODE;
  if (!paused && !asksAgain && isBusy(error))
    return (
      <BusyNotice detail={detail}>
        <TryAgain onClick={onRetry} />
      </BusyNotice>
    );
  return (
    <Notice tone={paused ? 'warn' : 'error'}>
      <p>
        {paused ? `Sodax isn’t answering right now.${asksAgain ? ' Trying again soon.' : ''}` : `Sodax couldn’t ${what}.`} <TryAgain onClick={onRetry} />
      </p>
      {detail ? (
        <Fold summary="Details">
          <div className="details">
            <span>{detail}</span>
          </div>
        </Fold>
      ) : null}
    </Notice>
  );
}

function PrepareProblem({ noun, prepared, onRetry }: { noun: string; prepared: Prepared | null; onRetry(): void }) {
  const failed = prepared && (!prepared.approval.ok ? prepared.approval : !prepared.build.ok ? prepared.build : null);
  return <SodaxProblem what={`prepare the ${noun}`} error={failed} onRetry={onRetry} />;
}

/** What happens after the send: Sodax's part, then the arrival. */
function TrackingSteps({ tracking: t, from, to, onKeepWatching }: { tracking: Tracking; from: DemoToken; to: DemoToken; onKeepWatching(): void }) {
  const isBridge = t.flow === 'bridge';
  const delivered = t.phase === 'delivered';
  const failed = t.phase === 'failed';
  const through = delivered || (isBridge ? bridgeStage(t) === 'settled' : t.progress?.stage === 'solved');
  return (
    <ol className="steps">
      <Step n={1} state="done" title={`Sent on ${CHAIN_NAMES[from.chain]}`}>
        <TxLink chain={from.chain} hash={t.srcTxHash} label="Transaction" />
      </Step>
      <Step n={2} state={failed ? 'error' : through ? 'done' : t.phase === 'watching' ? 'now' : 'wait'} title={failed ? `Sodax didn’t finish the ${t.flow}` : isBridge ? 'Sodax is bridging it' : 'Sodax is swapping it'}>
        {failed ? (
          <>
            {isBridge
              ? 'Contact Journear support with your Support ID and the transaction link.'
              : `If it isn’t filled in time, Sodax returns your ${from.symbol}.`}
            {t.progress?.detail ? <div>{t.progress.detail}</div> : null}
            {t.progress?.hubTxHash ? (
              <div>
                <TxLink chain="sonic" hash={t.progress.hubTxHash} label="On Sodax’s hub" />
              </div>
            ) : null}
          </>
        ) : through ? null : (
          <HandOffProblem tracking={t} />
        )}
      </Step>
      <Step n={3} state={delivered ? 'done' : failed ? 'todo' : t.phase === 'timed_out' || t.phase === 'settling' ? 'wait' : through ? 'now' : 'todo'} title={`${delivered ? 'Arrived' : 'Arrives'} on ${CHAIN_NAMES[to.chain]}`}>
        {delivered ? (
          <strong>
            +{formatAmount(t.received ?? 0n, to.decimals, 6)} {to.symbol}
          </strong>
        ) : t.baseline === undefined && !failed && (through || t.phase !== 'watching') ? (
          `Check your ${to.symbol} balance on ${CHAIN_NAMES[to.chain]}: this page couldn’t read it.`
        ) : t.phase === 'timed_out' ? (
          <>
            It hasn’t arrived yet.{isBridge ? ' If it doesn’t, contact Journear support with your Support ID and the transaction link.' : ''}
            <div className="actions">
              <button type="button" className="btn btn-secondary btn-small" onClick={onKeepWatching}>
                Keep watching
              </button>
            </div>
          </>
        ) : t.phase === 'settling' ? (
          'This is taking a little longer than usual.'
        ) : null}
        {t.deliveryTxHash ? (
          <div>
            <TxLink chain={to.chain} hash={t.deliveryTxHash} label="Delivered" />
          </div>
        ) : null}
      </Step>
    </ol>
  );
}

function TestnetPanel({ wallets, addresses, loading }: { wallets: { sepolia: ReturnType<typeof baseSepoliaProvider> } | null; addresses: WalletAddresses | null; loading: boolean }) {
  const testnet = useAction<{ hash: string; status?: string }>();
  return (
    <Panel id="testnet" title="The same provider, on testnet" code={TESTNET_CODE} codeTitle="Journear: the provider on Base Sepolia">
      <p>
        Sends 0 ETH to yourself on {BASE_SEPOLIA.name}. For the network fee, get free{' '}
        <a href={BASE_SEPOLIA.faucet} target="_blank" rel="noreferrer">
          test ETH
        </a>{' '}
        first.
      </p>
      {!addresses && loading ? (
        <WalletComing />
      ) : !addresses ? (
        <p style={{ margin: 0, color: 'var(--muted)' }}>Sign in first.</p>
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
