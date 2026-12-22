// Hana's sandbox "mainnet demo" for this app, as the SDK reports it: `useMainnetDemo()` gives `{ demo, known }`
// (docs/integration.md section 12, "Test and live keys"). `known` is false until `hana.ready` resolves, so a null `demo`
// then means "not known yet", and after it "off". These helpers are pure, so they are unit-tested.
import { knownToken } from '@hana-id/core';
import type { MainnetDemo } from '@hana-id/web';
import { ARBITRUM_MAINNET, BASE_MAINNET, SONIC_MAINNET, STELLAR_PUBNET } from './config';
import { describeError, type ErrorInfo } from './errors';
import type { FlowMode } from '../swap/flow';
import { CHAIN_NAMES, type DemoChain } from '../tokens';

/** What `useMainnetDemo()` returns from `@hana-id/react`. */
export interface DemoView {
  demo: MainnetDemo | null;
  known: boolean;
}

export const isDemoOff = (v: DemoView): boolean => v.known && !v.demo;

/** One asset's price in force, for display. */
export interface DemoPrice {
  symbol: string;
  usd: number;
  source: 'live' | 'fixed';
}

export interface DemoRules {
  /** The mainnets Hana signs on for this app, for display: "Base (8453)", "Stellar (public network)". */
  networks: string[];
  base: boolean;
  /** Whether the demo names Arbitrum (42161): only ever told to SDK 0.9.0 and later. */
  arbitrum: boolean;
  stellar: boolean;
  /** Whether the demo names Sonic (146): only ever told to SDK 0.10.0 and later. */
  sonic: boolean;
  /** The per-transaction cap, fee included: 9.99, and "$9.99". */
  capUsd: number;
  capText: string;
  pricesReviewedAt: string;
  pricesValidUntil: Date;
  /** The prices in force, or null with a vault older than this SDK. */
  prices: DemoPrice[] | null;
  /** `live` only when every asset's price is live. */
  pricesSource: 'live' | 'fixed' | null;
  /** The oldest live price's time, or null when none is live. */
  pricesAt: Date | null;
}

export function demoRules(demo: MainnetDemo): DemoRules {
  const base = demo.evmChains.includes(BASE_MAINNET.id);
  const arbitrum = demo.evmChains.includes(ARBITRUM_MAINNET.id);
  const sonic = demo.evmChains.includes(SONIC_MAINNET.id);
  const stellar = demo.stellarNetworkPassphrase === STELLAR_PUBNET.networkPassphrase;
  const evmName = (id: number) => [BASE_MAINNET, ARBITRUM_MAINNET, SONIC_MAINNET].find((c) => c.id === id)?.name ?? 'EVM chain';
  const networks = [
    ...demo.evmChains.map((id) => `${evmName(id)} (${id})`),
    ...(stellar ? [`${STELLAR_PUBNET.name} (public network)`] : []),
  ];
  const capUsd = Number(demo.txCapUsd);
  return {
    networks,
    base,
    arbitrum,
    stellar,
    sonic,
    capUsd,
    capText: `$${demo.txCapUsd}`,
    pricesReviewedAt: demo.pricesReviewedAt,
    pricesValidUntil: new Date(demo.pricesValidUntilMs),
    prices: demo.prices
      ? (['ETH', 'XLM', 'USDC', 'EURC', 'S', 'USDT'] as const).flatMap((symbol) => {
          // S and USDT come from SDK 0.10.0 on, once Journear's side is current; older books have the first four.
          const p = (demo.prices!.assets as Record<string, { usd: string; source: 'live' | 'fixed' } | undefined>)[symbol];
          return p ? [{ symbol, usd: Number(p.usd), source: p.source }] : [];
        })
      : null,
    pricesSource: demo.prices?.source ?? null,
    pricesAt: demo.prices?.atMs ? new Date(demo.prices.atMs) : null,
  };
}

/**
 * Whether Hana's demo signs on `chain` for this app: true or false, or null while it can't tell. Arbitrum is true only
 * when the demo names 42161, which Journear tells SDK 0.9.0 and later only; Sonic only when it names 146, which
 * Journear tells SDK 0.10.0 and later only. Solana and Sui are false: the SDK this page
 * is on (0.10.0) reports no Solana or Sui mainnet demo, and the page offers no route from them (src/swap/routes.ts); P6
 * and P7 of M7 read it from the preview SDK.
 */
export function demoAllows(view: DemoView, chain: DemoChain): boolean | null {
  if (view.demo) {
    const rules = demoRules(view.demo);
    return chain === 'base' ? rules.base : chain === 'arbitrum' ? rules.arbitrum : chain === 'stellar' ? rules.stellar : chain === 'sonic' ? rules.sonic : false;
  }
  return view.known ? false : null;
}

/**
 * The networks among `chains` that Journear's demo doesn't sign on for this app, so the swap page's pickers show them as
 * not available yet, as a source and as a destination (Journear refuses both). Read from the demo itself: a network opens
 * here by itself once Journear names it. Empty while the demo is off or not known yet: the page then only shows what a
 * swap looks like, and its notices say nothing is signed.
 */
export const closedChains = (view: DemoView, chains: readonly DemoChain[]): DemoChain[] =>
  view.demo ? chains.filter((c) => demoAllows(view, c) === false) : [];

/** The line under the network pickers for `closed`, or null when every network is open. */
export function closedChainsLine(closed: readonly DemoChain[]): string | null {
  const names = closed.map((c) => CHAIN_NAMES[c]);
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} isn’t available yet.`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} aren’t available yet.`;
}

/**
 * The three USDT tokens of the USDT bridge, by chain id: Sonic's, Base's and Arbitrum's (src/tokens.ts; Journear's
 * BRIDGE_USDT in core mainnet-demo.ts).
 */
export const BRIDGE_USDT: readonly { chainId: number; address: string }[] = [
  { chainId: SONIC_MAINNET.id, address: '0x6047828dc181963ba44974801FF68e538dA5eaF9' },
  { chainId: BASE_MAINNET.id, address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2' },
  { chainId: ARBITRUM_MAINNET.id, address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' },
];

/** Whether the SDK's token list (`knownToken` from `@hana-id/core`) lists this EVM token as USDT with 6 decimals. */
export const sdkListsUsdt = (chainId: number, address: string): boolean => {
  const t = knownToken({ kind: 'evm', chainId }, address);
  return t !== null && t.kind === 'token' && t.symbol === 'USDT' && t.decimals === 6;
};

/**
 * Whether Journear signs the USDT bridge for this app, so the page may offer it (src/swap/routes.ts USDT_GATE), read at
 * runtime from the SDK, as Journear's own rule (core mainnet-demo.ts `allUsdtCleared`, `checkBridgeToken`) has it:
 * - all three USDT tokens are on the SDK's token list (`listed`; Journear moves each row there from its list awaiting
 *   the Tech Lead once the issuer's page is checked, and lists USDT in its demo only when all three have moved);
 * - the demo names Base, Arbitrum and Sonic (the USDT bridge is read only under Sonic's switch, SDK 0.10.0 and later);
 * - the demo prices USDT (`hana.mainnetDemo.prices.assets.USDT`, SDK 0.10.0 and later, once Journear's side is current).
 * Any one missing, or the demo off or not known yet: false, and the USDT bridge stays hidden. The SDK this page is on
 * (0.10.0) lists all three, so what is left is Journear's side: the demo on for the app, with Sonic switched on.
 */
export function usdtBridgeOpen(view: DemoView, listed: (chainId: number, address: string) => boolean = sdkListsUsdt): boolean {
  const demo = view.demo;
  if (!demo) return false;
  const chains = [BASE_MAINNET.id, ARBITRUM_MAINNET.id, SONIC_MAINNET.id];
  if (!chains.every((id) => demo.evmChains.includes(id))) return false;
  const usdt = (demo.prices?.assets as Record<string, unknown> | undefined)?.USDT;
  if (usdt === undefined || usdt === null) return false;
  return BRIDGE_USDT.every((t) => listed(t.chainId, t.address));
}

/**
 * The line for a source chain Journear's demo doesn't sign on (Arbitrum before SDK 0.9.0, Sonic before SDK 0.10.0): shown
 * on the approval step and the send step, whose buttons are then off.
 */
export const demoRefusalLine = (chain: DemoChain): string =>
  `Journear will refuse this before signing: its mainnet demo doesn’t sign on ${CHAIN_NAMES[chain]} for this app.`;

/**
 * What the "Sign and send with Journear" step says, for a swap or a bridge alike. On a source chain the demo doesn't sign
 * on it says, before the click, that Journear will refuse, ahead of any approval (which Journear would refuse too).
 */
export function sendStepLine(a: {
  built: boolean;
  approvalPending: boolean;
  signsHere: boolean | null;
  flow: FlowMode;
  token: { chain: DemoChain; symbol: string };
  capText: string;
}): string {
  const chain = CHAIN_NAMES[a.token.chain];
  if (!a.built) return `Build the ${a.flow} first.`;
  if (a.signsHere === false) return demoRefusalLine(a.token.chain);
  if (a.approvalPending) return `Approve ${a.token.symbol} first (step 2).`;
  return `Journear values the transaction (at most ${a.capText}) and shows it for approval; it then goes out on ${chain}.`;
}

export interface RefusalText {
  tone: 'info' | 'warn' | 'error';
  title: string;
  body: string;
  info: ErrorInfo;
}

/**
 * The bridge's "can't check" refusal, by token (wording signed by the Tech Lead): USDC also has a swap (the Bridge/Swap
 * switch), USDT is bridge-only.
 */
export const bridgeRefusalBody = (symbol: string | undefined): string =>
  symbol === 'USDT'
    ? 'Nothing was signed and nothing moved. USDT can only be bridged here, so try again later.'
    : 'Nothing was signed and nothing moved. To move USDC now, choose Swap above.';

/**
 * Hana's mainnet refusal (errors.ts MAINNET_REFUSAL_REASONS) in plain words, given what the page knows of the demo.
 * `symbol`: the token sent (it picks the bridge refusal's line). Null for any other error.
 */
export function refusalText(error: unknown, view: DemoView, chain: DemoChain, flow: FlowMode = 'swap', symbol?: string): RefusalText | null {
  const info = describeError(error);
  switch (info.reason) {
    case 'mainnet_not_allowed':
      if (view.demo) {
        const rules = demoRules(view.demo);
        return {
          tone: 'error',
          title: `Journear’s mainnet demo doesn’t cover this ${CHAIN_NAMES[chain]} request.`,
          body: `It signs on ${rules.networks.join(' and ')} only, and this request names another network, so Journear refused before anything was signed.`,
          info,
        };
      }
      return {
        tone: 'info',
        title: 'Mainnet signing is off for this app.',
        body:
          'Journear refused before anything was signed: this is a test app (pk_test_ key), and test apps sign for test networks only unless Journear’s sandbox mainnet demo is on for the app. ' +
          (isDemoOff(view) ? 'Journear says it is off right now. ' : '') +
          'Balances, quotes and the built transaction above are real; only the signature stops here.',
        info,
      };
    case 'mainnet_demo_over_cap':
      return {
        tone: 'warn',
        title: 'Over Journear’s mainnet demo limit.',
        body:
          (info.usd && info.capUsd
            ? `Journear values this request at ${info.usd}; its mainnet demo signs at most ${info.capUsd} per transaction, fee included. `
            : 'Journear’s mainnet demo signs only up to its per-transaction limit, fee included. ') +
          'Journear counts the amount and the transaction’s maximum fee at its own prices (market plus 5%, or its fixed table). Nothing was signed: try a smaller amount.',
        info,
      };
    case 'mainnet_demo_wrong_destination':
      return {
        tone: 'error',
        title: 'Journear refused: the funds wouldn’t reach your wallet.',
        body: 'Nothing was signed. Build it again from this page; if it happens again, stop and contact the app.',
        info,
      };
    case 'mainnet_demo_unknown_call':
      if (flow === 'bridge')
        return {
          tone: 'error',
          title: 'Journear can’t check this bridge yet.',
          body: bridgeRefusalBody(symbol),
          info,
        };
      return {
        tone: 'error',
        title: 'Journear couldn’t value this request.',
        body: 'Journear’s mainnet demo signs only requests it can value, and it couldn’t tell how much this one could move, so it refused before anything was signed. Send Journear the details below.',
        info,
      };
    case 'mainnet_demo_unpriced':
      return {
        tone: 'error',
        title: 'Journear has no price for an asset in this request.',
        body: 'Journear’s mainnet demo prices ETH, XLM, USDC and EURC, and on Sonic S and USDT, and refuses anything else before signing. Nothing was signed.',
        info,
      };
    case 'mainnet_demo_prices_stale':
      return {
        tone: 'error',
        title: 'Journear’s mainnet demo prices have expired.',
        body: 'Journear signs nothing under the demo until it reviews its price table. Nothing was signed; tell Journear.',
        info,
      };
    case 'mainnet_demo_unconfirmed':
      return {
        tone: 'warn',
        title: 'Journear couldn’t confirm the mainnet demo just now.',
        body: 'Journear checks with its service that the demo is still on before each mainnet signature, and that check didn’t answer. Nothing was signed: try again in a few seconds.',
        info,
      };
    default:
      return null;
  }
}
