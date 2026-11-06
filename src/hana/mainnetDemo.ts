// Hana's sandbox "mainnet demo" for this app, as the SDK reports it: `hana.mainnetDemo` (the rules, or null) and the
// `mainnetDemoChanged` event. docs/integration.md section 12, "Test and live keys".
//
// `hana.mainnetDemo` is null both while the vault is still connecting and when the demo is off, so the page waits for
// `hana.ready` before it says "off". The vault announces the demo before `ready` resolves.
// Pure (no React), so it is unit-tested; src/hana/useMainnetDemo.ts is the hook.
import type { MainnetDemo } from '@hana-id/web';
import { BASE_MAINNET, STELLAR_PUBNET } from './config';
import { describeError, type ErrorInfo } from './errors';
import type { DemoChain } from '../tokens';

export type DemoState =
  /** The vault hasn't connected yet. */
  | { status: 'checking' }
  | { status: 'on'; demo: MainnetDemo }
  | { status: 'off' }
  /** Hana didn't load (`ready` rejected): the page can't tell. */
  | { status: 'unknown' };

/** What watchMainnetDemo needs of a HanaClient. */
export interface DemoSource {
  readonly mainnetDemo: MainnetDemo | null;
  readonly ready: Promise<void>;
  on(event: 'mainnetDemoChanged', listener: (demo: MainnetDemo | null) => void): unknown;
  off(event: 'mainnetDemoChanged', listener: (demo: MainnetDemo | null) => void): unknown;
}

/** Calls `onChange` with the demo's state now and whenever it changes. Returns the unsubscribe. */
export function watchMainnetDemo(client: DemoSource, onChange: (state: DemoState) => void): () => void {
  let ready: 'pending' | 'done' | 'failed' = 'pending';
  let stopped = false;
  const push = () => {
    if (stopped) return;
    const demo = client.mainnetDemo;
    onChange(demo ? { status: 'on', demo } : ready === 'done' ? { status: 'off' } : ready === 'failed' ? { status: 'unknown' } : { status: 'checking' });
  };
  const listener = () => push();
  client.on('mainnetDemoChanged', listener);
  client.ready.then(
    () => ((ready = 'done'), push()),
    () => ((ready = 'failed'), push()),
  );
  push();
  return () => {
    stopped = true;
    client.off('mainnetDemoChanged', listener);
  };
}

export interface DemoRules {
  /** The mainnets Hana signs on for this app, for display: "Base (8453)", "Stellar (public network)". */
  networks: string[];
  base: boolean;
  stellar: boolean;
  /** The per-transaction cap, fee included: 9.99, and "$9.99". */
  capUsd: number;
  capText: string;
  pricesReviewedAt: string;
  pricesValidUntil: Date;
}

export function demoRules(demo: MainnetDemo): DemoRules {
  const base = demo.evmChains.includes(BASE_MAINNET.id);
  const stellar = demo.stellarNetworkPassphrase === STELLAR_PUBNET.networkPassphrase;
  const networks = [
    ...demo.evmChains.map((id) => (id === BASE_MAINNET.id ? `${BASE_MAINNET.name} (${id})` : `EVM chain ${id}`)),
    ...(stellar ? [`${STELLAR_PUBNET.name} (public network)`] : []),
  ];
  const capUsd = Number(demo.txCapUsd);
  return {
    networks,
    base,
    stellar,
    capUsd,
    capText: `$${demo.txCapUsd}`,
    pricesReviewedAt: demo.pricesReviewedAt,
    pricesValidUntil: new Date(demo.pricesValidUntilMs),
  };
}

/** Whether Hana's demo signs on `chain` for this app: true or false, or null while it can't tell. */
export function demoAllows(state: DemoState, chain: DemoChain): boolean | null {
  if (state.status === 'on') return chain === 'base' ? demoRules(state.demo).base : demoRules(state.demo).stellar;
  return state.status === 'off' ? false : null;
}

export interface RefusalText {
  tone: 'info' | 'warn' | 'error';
  title: string;
  body: string;
  info: ErrorInfo;
}

const CHAIN_NAME: Record<DemoChain, string> = { base: 'Base', stellar: 'Stellar' };

/**
 * Hana's mainnet refusal (errors.ts MAINNET_REFUSAL_REASONS) in plain words, given what the page knows of the demo.
 * Null for any other error.
 */
export function refusalText(error: unknown, state: DemoState, chain: DemoChain): RefusalText | null {
  const info = describeError(error);
  switch (info.reason) {
    case 'mainnet_not_allowed':
      if (state.status === 'on') {
        const rules = demoRules(state.demo);
        return {
          tone: 'error',
          title: `Hana’s mainnet demo doesn’t cover this ${CHAIN_NAME[chain]} request.`,
          body: `It signs on ${rules.networks.join(' and ')} only, and this request names another network, so Hana refused before anything was signed.`,
          info,
        };
      }
      return {
        tone: 'info',
        title: 'Mainnet signing is off for this app.',
        body:
          'Hana refused before anything was signed: this is a test app (pk_test_ key), and test apps sign for test networks only unless Hana’s sandbox mainnet demo is on for the app. ' +
          (state.status === 'off' ? 'Hana says it is off right now. ' : '') +
          'Balances, quotes and the built transaction above are real; only the signature stops here.',
        info,
      };
    case 'mainnet_demo_over_cap':
      return {
        tone: 'warn',
        title: 'Over Hana’s mainnet demo limit.',
        body:
          (info.usd && info.capUsd
            ? `Hana values this request at ${info.usd}; its mainnet demo signs at most ${info.capUsd} per transaction, fee included. `
            : 'Hana’s mainnet demo signs only up to its per-transaction limit, fee included. ') +
          'Hana uses its own, deliberately high prices, so the page’s estimate (Sodax’s oracle) can be lower than Hana’s. Nothing was signed: try a smaller amount.',
        info,
      };
    case 'mainnet_demo_unknown_call':
      return {
        tone: 'error',
        title: 'Hana couldn’t value this request.',
        body: 'Hana’s mainnet demo signs only requests it can value, and it couldn’t tell how much this one could move, so it refused before anything was signed. Send Hana the details below.',
        info,
      };
    case 'mainnet_demo_unpriced':
      return {
        tone: 'error',
        title: 'Hana has no price for an asset in this request.',
        body: 'Hana’s mainnet demo prices ETH, XLM, USDC and EURC only, and refuses anything else before signing. Nothing was signed.',
        info,
      };
    case 'mainnet_demo_prices_stale':
      return {
        tone: 'error',
        title: 'Hana’s mainnet demo prices have expired.',
        body: 'Hana signs nothing under the demo until it reviews its price table. Nothing was signed; tell Hana.',
        info,
      };
    case 'mainnet_demo_unconfirmed':
      return {
        tone: 'warn',
        title: 'Hana couldn’t confirm the mainnet demo just now.',
        body: 'Hana checks with its service that the demo is still on before each mainnet signature, and that check didn’t answer. Nothing was signed: try again in a few seconds.',
        info,
      };
    default:
      return null;
  }
}
