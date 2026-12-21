// Hana's sandbox "mainnet demo" for this app, as the SDK reports it: `useMainnetDemo()` gives `{ demo, known }`
// (docs/integration.md section 12, "Test and live keys"). `known` is false until `hana.ready` resolves, so a null `demo`
// then means "not known yet", and after it "off". These helpers are pure, so they are unit-tested.
import type { MainnetDemo } from '@hana-id/web';
import { BASE_MAINNET, SONIC_MAINNET, STELLAR_PUBNET } from './config';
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
  const sonic = demo.evmChains.includes(SONIC_MAINNET.id);
  const stellar = demo.stellarNetworkPassphrase === STELLAR_PUBNET.networkPassphrase;
  const evmName = (id: number) => (id === BASE_MAINNET.id ? BASE_MAINNET.name : id === SONIC_MAINNET.id ? SONIC_MAINNET.name : 'EVM chain');
  const networks = [
    ...demo.evmChains.map((id) => `${evmName(id)} (${id})`),
    ...(stellar ? [`${STELLAR_PUBNET.name} (public network)`] : []),
  ];
  const capUsd = Number(demo.txCapUsd);
  return {
    networks,
    base,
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
 * Whether Hana's demo signs on `chain` for this app: true or false, or null while it can't tell. Sonic is true only
 * when the demo names 146, which Journear tells SDK 0.10.0 and later only. Solana and Sui are false: the SDK this page
 * is on (0.8.0) reports no Solana or Sui mainnet demo, and the page offers no route from them (src/swap/routes.ts); P6
 * and P7 of M7 read it from the preview SDK.
 */
export function demoAllows(view: DemoView, chain: DemoChain): boolean | null {
  if (view.demo) {
    const rules = demoRules(view.demo);
    return chain === 'base' ? rules.base : chain === 'stellar' ? rules.stellar : chain === 'sonic' ? rules.sonic : false;
  }
  return view.known ? false : null;
}

/**
 * What the "Sign and send with Journear" step says, for a swap or a bridge alike. On a source chain the demo doesn't sign
 * on (Sonic before SDK 0.10.0) it says, before the click, that Journear will refuse.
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
  if (a.approvalPending) return `Approve ${a.token.symbol} first (step 2).`;
  if (a.signsHere === false) return `Journear will refuse this before signing: its mainnet demo doesn’t sign on ${chain} for this app.`;
  return `Journear values the transaction (at most ${a.capText}) and shows it for approval; it then goes out on ${chain}.`;
}

export interface RefusalText {
  tone: 'info' | 'warn' | 'error';
  title: string;
  body: string;
  info: ErrorInfo;
}

/**
 * Hana's mainnet refusal (errors.ts MAINNET_REFUSAL_REASONS) in plain words, given what the page knows of the demo.
 * Null for any other error.
 */
export function refusalText(error: unknown, view: DemoView, chain: DemoChain, flow: FlowMode = 'swap'): RefusalText | null {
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
          title: 'Journear couldn’t value this bridge.',
          body: 'Journear’s mainnet demo signs only requests it can value, and support for Sodax’s bridge is still being added to Journear’s vault: until the vault this app uses has it, every bridge stops here. Nothing was signed and nothing moved. To move USDC now, press Swap in the Bridge/Swap switch above.',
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
