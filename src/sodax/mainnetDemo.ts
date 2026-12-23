// Hana's sandbox "mainnet demo" for this app, as the SDK reports it: `useMainnetDemo()` gives `{ demo, known }`
// (docs/integration.md section 12, "Test and live keys"). `known` is false until `hana.ready` resolves, so a null `demo`
// then means "not known yet", and after it "off". These helpers are pure, so they are unit-tested.
import { knownToken } from '@hana-id/core';
import type { MainnetDemo } from '@hana-id/web';
import { ARBITRUM_MAINNET, BASE_MAINNET, SONIC_MAINNET, STELLAR_PUBNET } from '../hana/config';
import { describeError, isMainnetRefusal, overCapText, type ErrorInfo } from '../hana/errors';
import type { FlowMode } from './routes';
import { CHAIN_NAMES, type DemoChain } from './tokens';

/** What `useMainnetDemo()` returns from `@hana-id/react`. */
export interface DemoView {
  demo: MainnetDemo | null;
  known: boolean;
}

export const isDemoOff = (v: DemoView): boolean => v.known && !v.demo;

/** The networks Hana's demo names for this app. */
export interface DemoNetworks {
  base: boolean;
  /** Arbitrum (42161): only ever told to SDK 0.9.0 and later. */
  arbitrum: boolean;
  stellar: boolean;
  /** Sonic (146): only ever told to SDK 0.10.0 and later. */
  sonic: boolean;
}

export const demoNetworks = (demo: MainnetDemo): DemoNetworks => ({
  base: demo.evmChains.includes(BASE_MAINNET.id),
  arbitrum: demo.evmChains.includes(ARBITRUM_MAINNET.id),
  stellar: demo.stellarNetworkPassphrase === STELLAR_PUBNET.networkPassphrase,
  sonic: demo.evmChains.includes(SONIC_MAINNET.id),
});

/**
 * Whether Hana's demo signs on `chain` for this app: true or false, or null while it can't tell. Arbitrum is true only
 * when the demo names 42161, which Journear tells SDK 0.9.0 and later only; Sonic only when it names 146, which
 * Journear tells SDK 0.10.0 and later only. Solana and Sui are false: the SDK this page
 * is on (0.10.2) reports no Solana or Sui mainnet demo, and the page offers no route from them (src/sodax/routes.ts); P6
 * and P7 of M7 read it from the preview SDK.
 */
export function demoAllows(view: DemoView, chain: DemoChain): boolean | null {
  if (view.demo) {
    const on = demoNetworks(view.demo);
    return chain === 'solana' || chain === 'sui' ? false : on[chain];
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
 * The three USDT tokens of the USDT bridge, by chain id: Sonic's, Base's and Arbitrum's (src/sodax/tokens.ts; Journear's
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
 * Whether Journear signs the USDT bridge for this app, so the page may offer it (src/sodax/routes.ts USDT_GATE), read at
 * runtime from the SDK, as Journear's own rule (core mainnet-demo.ts `allUsdtCleared`, `checkBridgeToken`) has it:
 * - all three USDT tokens are on the SDK's token list (`listed`; Journear moves each row there from its list awaiting
 *   the Tech Lead once the issuer's page is checked, and lists USDT in its demo only when all three have moved);
 * - the demo names Base, Arbitrum and Sonic (the USDT bridge is read only under Sonic's switch, SDK 0.10.0 and later);
 * - the demo prices USDT (`hana.mainnetDemo.prices.assets.USDT`, SDK 0.10.0 and later, once Journear's side is current).
 * Any one missing, or the demo off or not known yet: false, and the USDT bridge stays hidden. The SDK this page is on
 * (0.10.2) lists all three, so what is left is Journear's side: the demo on for the app, with Sonic switched on.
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

/** The line for a source chain Journear's demo doesn't sign on for this app; the buttons are then off. */
export const demoRefusalLine = (chain: DemoChain): string => `Journear doesn’t sign on ${CHAIN_NAMES[chain]} for this app yet.`;

export interface RefusalText {
  tone: 'info' | 'warn' | 'error';
  title: string;
  /** Empty when the title says it all. */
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
  if (!isMainnetRefusal(error)) return null;
  const info = describeError(error);
  switch (info.reason) {
    case 'mainnet_not_allowed':
      if (!view.demo) return { tone: 'info', title: 'Mainnet signing is off for this app.', body: 'Ask Journear to turn it on.', info };
      if (demoAllows(view, chain) === false) return { tone: 'error', title: demoRefusalLine(chain), body: '', info };
      break;
    case 'mainnet_demo_over_cap':
      return { tone: 'error', title: overCapText(info.capUsd), body: '', info };
    case 'mainnet_demo_unknown_call':
      if (flow === 'bridge') return { tone: 'error', title: 'Journear can’t check this bridge yet.', body: bridgeRefusalBody(symbol), info };
      break;
    case 'mainnet_demo_unconfirmed':
      return { tone: 'warn', title: 'Journear couldn’t check this just now.', body: 'Nothing was signed. Try again in a few seconds.', info };
  }
  return { tone: 'error', title: 'Journear refused this request.', body: 'Nothing was signed.', info };
}
