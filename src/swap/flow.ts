// Swap or bridge. USDC to USDC across chains can go either way, and the page starts on Bridge for that pair; every other
// pair is a swap. The user's choice lasts as long as the pair does: changing the token or the direction forgets it. Pure,
// so it is unit-tested.
import { isBridgePair, type DemoToken } from '../tokens';

export type FlowMode = 'swap' | 'bridge';

/** What the user picked on the Bridge/Swap switch, and for which pair. */
export interface FlowChoice {
  pair: string;
  mode: FlowMode;
}

export const pairKey = (from: DemoToken, to: DemoToken): string => `${from.id}>${to.id}`;

/** The mode for this pair: Swap unless it is bridgeable, then the user's choice for this pair, then Bridge. */
export function flowMode(from: DemoToken, to: DemoToken, choice: FlowChoice | null): FlowMode {
  if (!isBridgePair(from, to)) return 'swap';
  return choice?.pair === pairKey(from, to) ? choice.mode : 'bridge';
}

/** `choice` if it is still about `pair`, else null: leaving a pair and coming back starts on the default again. */
export function keepChoice(choice: FlowChoice | null, pair: string): FlowChoice | null {
  return choice?.pair === pair ? choice : null;
}
