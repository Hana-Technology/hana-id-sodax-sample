// The routes the demo's swap page can offer, pinned from the M7 plan (section 1, "Routes the merged code allows"):
// which network to which, swap or bridge, which tokens, and whether Journear's merged code signs it with nothing left
// to sign or answer (`live`). Pure, so it is unit-tested; nothing here reads the network.
//
// The page offers a route only when it is live and both its networks are in PAGE_CHAINS (Base, Stellar and Sonic), so
// the Solana and Sui rows change nothing on the page until the Tech Lead says which routes to show (M7 question 3).
//
// Refused by Journear, so never a row here (routes.test.ts pins each):
// - any route within one network (Solana ⇄ Solana is out of the payout list, D1192 point 4; Sui ⇄ Sui wasn't checked);
// - EURC on Solana or Sui (Journear lists none there).
import { isBridgePair, PAGE_CHAINS, tokensOn, type DemoChain, type DemoToken } from '../tokens';
import type { FlowMode } from './flow';

export interface Route {
  from: DemoChain;
  to: DemoChain;
  flow: FlowMode;
  /** The symbols paid on `from`. */
  pay: readonly string[];
  /** The symbols received on `to`. */
  receive: readonly string[];
  /**
   * Whether Journear's merged code signs it once deployed and switched on, with no reviewed entry still to sign and no
   * answer from Sodax still owed. False while it waits on `waitsFor`.
   */
  live: boolean;
  /** What it waits for beyond the deploy and the switch-on (empty when live): entry names, and S1 (Sodax's answer). */
  waitsFor: readonly string[];
}

const symbols = (chain: DemoChain): readonly string[] => tokensOn(chain).map((t) => t.symbol);
const USDC = ['USDC'] as const;
/** For the USDT bridge (D1214), once Journear signs it: see tokens.ts BRIDGE_SYMBOLS. Unused today. */
export const USDT = ['USDT'] as const;

function swap(from: DemoChain, to: DemoChain, waitsFor: readonly string[] = []): Route {
  return { from, to, flow: 'swap', pay: symbols(from), receive: symbols(to), live: waitsFor.length === 0, waitsFor };
}

/** A 1:1 bridge of `symbols` (USDC unless said) from one chain to the other: each pays and receives the same symbol. */
function bridge(from: DemoChain, to: DemoChain, waitsFor: readonly string[] = [], symbols: readonly string[] = USDC): Route {
  return { from, to, flow: 'bridge', pay: symbols, receive: symbols, live: waitsFor.length === 0, waitsFor };
}

export const ROUTES: readonly Route[] = [
  // Base ⇄ Stellar: the page's routes today.
  swap('base', 'stellar'),
  swap('stellar', 'base'),
  bridge('base', 'stellar'),
  bridge('stellar', 'base'),
  // Sonic (S6), both ways with Base and Stellar: swaps of S, wS, USDC, USDT and WETH, and the USDC bridge. In hana-id's
  // merged code: the createIntent reader (B1) and payouts on Sonic (B2); the bridge to Sonic (D1) and from it (D3) are
  // in review. Journear signs on Sonic only when its demo names 146 (`hana.mainnetDemo.evmChains`, SDK 0.10.0 and
  // later); until then the page says so before the click, and Journear refuses before any window (4100).
  swap('base', 'sonic'),
  swap('sonic', 'base'),
  swap('stellar', 'sonic'),
  swap('sonic', 'stellar'),
  bridge('base', 'sonic'),
  bridge('sonic', 'base'),
  bridge('stellar', 'sonic'),
  bridge('sonic', 'stellar'),
  // Base or Stellar → Solana or Sui: payouts, which wait on no entry (D1137 A1).
  swap('base', 'solana'),
  swap('stellar', 'solana'),
  swap('base', 'sui'),
  swap('stellar', 'sui'),
  bridge('base', 'solana'),
  bridge('stellar', 'solana'),
  bridge('base', 'sui'),
  bridge('stellar', 'sui'),
  // From Sui: Sui's own entry only (D1192 point 3, "as built"); swaps also wait on Sodax's S1.
  bridge('sui', 'base', ['sodax-sui-bridge']),
  bridge('sui', 'stellar', ['sodax-sui-bridge']),
  bridge('sui', 'solana', ['sodax-sui-bridge']),
  swap('sui', 'base', ['sodax-sui-swap', 'S1']),
  swap('sui', 'stellar', ['sodax-sui-swap', 'S1']),
  swap('sui', 'solana', ['sodax-sui-swap', 'S1']),
  // From Solana: both ends' entries (D1192 point 3); swaps also wait on S1. The bridge to Sui is signed for any
  // session with a Sui address (hana-id M6h; it was refused as `mainnet_demo_unknown_call` before, M6g).
  bridge('solana', 'base', ['sodax-solana-bridge', 'sodax-base-bridge']),
  bridge('solana', 'stellar', ['sodax-solana-bridge', 'sodax-stellar-bridge']),
  bridge('solana', 'sui', ['sodax-solana-bridge', 'sodax-sui-bridge']),
  swap('solana', 'base', ['sodax-solana-swap', 'sodax-base-swap', 'S1']),
  swap('solana', 'stellar', ['sodax-solana-swap', 'sodax-stellar-swap', 'S1']),
  swap('solana', 'sui', ['sodax-solana-swap', 'sodax-sui-swap', 'S1']),
];

/** The route for these two tokens and this flow, live or not, or undefined when Journear refuses it. */
export function findRoute(from: DemoToken, to: DemoToken, flow: FlowMode): Route | undefined {
  return ROUTES.find((r) => r.from === from.chain && r.to === to.chain && r.flow === flow && r.pay.includes(from.symbol) && r.receive.includes(to.symbol));
}

/** Whether the pair can go over Sodax's USDC bridge here: a bridgeable pair (USDC ⇄ USDC) with a bridge route. */
export const canBridge = (from: DemoToken, to: DemoToken): boolean => isBridgePair(from, to) && findRoute(from, to, 'bridge') !== undefined;

/** The routes the page offers: live, with both networks among `chains`. */
export const offeredRoutes = (chains: readonly DemoChain[] = PAGE_CHAINS): Route[] => ROUTES.filter((r) => r.live && chains.includes(r.from) && chains.includes(r.to));

/** Whether the page offers some route (swap or bridge) for these two tokens. */
export const isOffered = (from: DemoToken, to: DemoToken, chains: readonly DemoChain[] = PAGE_CHAINS): boolean =>
  offeredRoutes(chains).some((r) => r.from === from.chain && r.to === to.chain && r.pay.includes(from.symbol) && r.receive.includes(to.symbol));

/** The networks the source picker lists, in `chains` order. */
export const sourceChains = (chains: readonly DemoChain[] = PAGE_CHAINS): DemoChain[] => {
  const offered = offeredRoutes(chains);
  return chains.filter((c) => offered.some((r) => r.from === c));
};

/** The networks the destination picker lists for `from`, in `chains` order. */
export const destinationChains = (from: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS): DemoChain[] => {
  const offered = offeredRoutes(chains);
  return chains.filter((c) => offered.some((r) => r.from === from && r.to === c));
};

/** The tokens the "You pay" select lists for this pair of networks: every token some offered route pays from. */
export const payTokens = (from: DemoChain, to: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS): DemoToken[] => {
  const routes = offeredRoutes(chains).filter((r) => r.from === from && r.to === to);
  return tokensOn(from).filter((t) => routes.some((r) => r.pay.includes(t.symbol)));
};

/** The tokens the "You receive" select lists for this pair of networks. */
export const receiveTokens = (from: DemoChain, to: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS): DemoToken[] => {
  const routes = offeredRoutes(chains).filter((r) => r.from === from && r.to === to);
  return tokensOn(to).filter((t) => routes.some((r) => r.receive.includes(t.symbol)));
};
