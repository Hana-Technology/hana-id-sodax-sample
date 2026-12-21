// Swap or bridge, and which networks. USDC to USDC across chains can go either way where the route table has a
// bridge, and the page starts on Bridge for that pair; every other pair is a swap. The user's choice lasts as long as
// the pair does: changing the token or the networks forgets it. The source and destination pickers keep the tokens'
// symbols where they can. Pure, so it is unit-tested.
import { gasToken, PAGE_CHAINS, type DemoChain, type DemoToken } from '../tokens';
import { canBridge, destinationChains, payTokens, receiveTokens } from './routes';

export type FlowMode = 'swap' | 'bridge';

/** What the user picked on the Bridge/Swap switch, and for which pair. */
export interface FlowChoice {
  pair: string;
  mode: FlowMode;
}

export const pairKey = (from: DemoToken, to: DemoToken): string => `${from.id}>${to.id}`;

/** The mode for this pair: Swap unless it is bridgeable, then the user's choice for this pair, then Bridge. */
export function flowMode(from: DemoToken, to: DemoToken, choice: FlowChoice | null): FlowMode {
  if (!canBridge(from, to)) return 'swap';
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

/**
 * The pair after choosing the destination network `to`: the paid token stays when the new route pays it, and the
 * received token keeps its symbol where `to` has it. Throws when the page offers nothing from the source to `to`.
 */
export function pickDestination(current: PickedPair, to: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS): PickedPair {
  const from = current.from.chain;
  const pays = payTokens(from, to, chains);
  const receives = receiveTokens(from, to, chains);
  if (pays.length === 0 || receives.length === 0) throw new Error(`No offered route from ${from} to ${to}`);
  return { from: keepSymbol(pays, current.from.symbol, from), to: keepSymbol(receives, current.to.symbol, to) };
}

/**
 * The pair after choosing the source network `from`. Choosing the current destination flips the direction, as the
 * two-way switch did: USDC → USDC becomes USDC ← USDC, ETH → USDC becomes USDC → ETH where the other side has it.
 * Otherwise the destination stays when the new source has a route to it (else the first one it has), and each token
 * keeps its symbol where it can. Throws when the page offers nothing from `from`.
 */
export function pickSource(current: PickedPair, from: DemoChain, chains: readonly DemoChain[] = PAGE_CHAINS): PickedPair {
  const destinations = destinationChains(from, chains);
  if (destinations.length === 0) throw new Error(`No offered route from ${from}`);
  const flip = from === current.to.chain && destinations.includes(current.from.chain);
  const to = flip ? current.from.chain : destinations.includes(current.to.chain) ? current.to.chain : destinations[0]!;
  const pays = payTokens(from, to, chains);
  const receives = receiveTokens(from, to, chains);
  const paySymbol = flip ? current.to.symbol : current.from.symbol;
  const receiveSymbol = flip ? current.from.symbol : current.to.symbol;
  return { from: keepSymbol(pays, paySymbol, from), to: keepSymbol(receives, receiveSymbol, to) };
}
