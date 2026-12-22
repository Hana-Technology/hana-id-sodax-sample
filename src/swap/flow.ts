// Swap or bridge, and which networks. USDC to USDC across chains can go either way where the route table has a
// bridge, and the page starts on Bridge for that pair; USDT to USDT between Base, Arbitrum and Sonic is only ever a
// bridge where one end is Base's or Arbitrum's (bridge-only) USDT; every other pair is a swap. The user's choice lasts as long as
// the pair does: changing the token or the networks forgets it. The source and destination pickers keep the tokens'
// symbols where they can. Pure, so it is unit-tested.
import { gasToken, PAGE_CHAINS, type DemoChain, type DemoToken } from '../sodax/tokens';
import { canBridge, destinationChains, findRoute, isOffered, offeredRoutes, payTokens, receiveTokensFor, type FlowMode } from '../sodax/routes';

export type { FlowMode };

/** What the user picked on the Bridge/Swap switch, and for which pair. */
export interface FlowChoice {
  pair: string;
  mode: FlowMode;
}

export const pairKey = (from: DemoToken, to: DemoToken): string => `${from.id}>${to.id}`;

/** Whether the pair can go either way, so the page shows the Bridge/Swap switch: it has a bridge and a swap. */
export const hasFlowChoice = (from: DemoToken, to: DemoToken): boolean => canBridge(from, to) && findRoute(from, to, 'swap') !== undefined;

/**
 * The mode for this pair: Swap unless it is bridgeable; Bridge when it has no swap (Base's or Arbitrum's USDT); else
 * the user's choice for this pair, then Bridge.
 */
export function flowMode(from: DemoToken, to: DemoToken, choice: FlowChoice | null): FlowMode {
  if (!canBridge(from, to)) return 'swap';
  if (!hasFlowChoice(from, to)) return 'bridge';
  return choice?.pair === pairKey(from, to) ? choice.mode : 'bridge';
}

/** `choice` if it is still about `pair`, else null: leaving a pair and coming back starts on the default again. */
export function keepChoice(choice: FlowChoice | null, pair: string): FlowChoice | null {
  return choice?.pair === pair ? choice : null;
}

/** The tokens after a pick: what the two selects show. */
export interface PickedPair {
  from: DemoToken;
  to: DemoToken;
}

/** The token with `symbol` among `list`, else the chain's gas token if listed, else the first. */
function keepSymbol(list: DemoToken[], symbol: string, chain: DemoChain): DemoToken {
  return list.find((t) => t.symbol === symbol) ?? list.find((t) => t.id === gasToken(chain).id) ?? list[0]!;
}

/** The pair with `pay` as the paid token on the source: the received token kept where `pay` reaches it, else its symbol. */
function withPay(pay: DemoToken, to: DemoChain, receiveSymbol: string, chains: readonly DemoChain[], open: readonly string[]): PickedPair {
  const receives = receiveTokensFor(pay, to, chains, open);
  if (receives.length === 0) throw new Error(`No offered route from ${pay.id} to ${to}`);
  return { from: pay, to: keepSymbol(receives, receiveSymbol, to) };
}

/**
 * The pair after choosing the paid token `pay` in the "You pay" select: the received token stays where `pay` reaches
 * it, else the one with the same symbol, else the first (Base's USDT reaches only USDT).
 */
export function pickPay(current: PickedPair, pay: DemoToken, chains: readonly DemoChain[] = PAGE_CHAINS, open: readonly string[] = []): PickedPair {
  const receives = receiveTokensFor(pay, current.to.chain, chains, open);
  if (receives.some((t) => t.id === current.to.id)) return { from: pay, to: current.to };
  return withPay(pay, current.to.chain, pay.symbol, chains, open);
}

/**
 * The pair after choosing the destination network `to`: the paid token stays when the new route pays it, and the
 * received token keeps its symbol where `to` has it. Throws when the page offers nothing from the source to `to`.
 */
export function pickDestination(current: PickedPair, to: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS, open: readonly string[] = []): PickedPair {
  const from = current.from.chain;
  const pays = payTokens(from, to, chains, open);
  if (pays.length === 0) throw new Error(`No offered route from ${from} to ${to}`);
  return withPay(keepSymbol(pays, current.from.symbol, from), to, current.to.symbol, chains, open);
}

/**
 * The pair after choosing the source network `from`. Choosing the current destination flips the direction, as the
 * two-way switch did: USDC → USDC becomes USDC ← USDC, ETH → USDC becomes USDC → ETH where the other side has it.
 * Otherwise the destination stays when the new source has a route to it (else the first one it has), and each token
 * keeps its symbol where it can. Throws when the page offers nothing from `from`.
 */
export function pickSource(current: PickedPair, from: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS, open: readonly string[] = []): PickedPair {
  const destinations = destinationChains(from, chains, open);
  if (destinations.length === 0) throw new Error(`No offered route from ${from}`);
  const flip = from === current.to.chain && destinations.includes(current.from.chain);
  const to = flip ? current.from.chain : destinations.includes(current.to.chain) ? current.to.chain : destinations[0]!;
  const pays = payTokens(from, to, chains, open);
  const paySymbol = flip ? current.to.symbol : current.from.symbol;
  const receiveSymbol = flip ? current.from.symbol : current.to.symbol;
  return withPay(keepSymbol(pays, paySymbol, from), to, receiveSymbol, chains, open);
}

/**
 * The pair the form goes back to: `preferred` while the page offers it, else the first offered route among `chains`, or
 * null when nothing is offered.
 */
export function startPair(preferred: PickedPair, chains: readonly DemoChain[] = PAGE_CHAINS, open: readonly string[] = []): PickedPair | null {
  if (isOffered(preferred.from, preferred.to, chains, open)) return preferred;
  const first = offeredRoutes(chains, open)[0];
  if (!first) return null;
  return withPay(keepSymbol(payTokens(first.from, first.to, chains, open), preferred.from.symbol, first.from), first.to, preferred.to.symbol, chains, open);
}

/**
 * Whether the form goes back to its default pair: when the pair is no longer offered (a route's gate shut, or a network
 * Journear's demo doesn't sign on), but not while
 * a transaction of it is being tracked (the form is locked then; "New swap" ends the tracking, and the reset follows),
 * nor while Journear's window is open for it (`inFlight`: an approve or a send whose result the page still needs).
 */
export const resetsPair = (offered: boolean, tracking: unknown, inFlight: boolean): boolean => !offered && tracking === null && !inFlight;
