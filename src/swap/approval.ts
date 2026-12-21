// The approval step's words: which Sodax contract an ERC-20 is allowed to, and how many Journear approvals that takes.
// Pure, so it is unit-tested (test/sonic.test.ts).
import { CHAIN_NAMES, type DemoToken } from '../tokens';
import type { FlowMode } from './flow';

/** Why an ERC-20 needs one more approval, and from whom: Sodax's spender differs by chain and by swap or bridge. */
export function approvalText(from: DemoToken, flow: FlowMode, reset: boolean): string {
  const spender =
    from.chain === 'sonic'
      ? flow === 'bridge'
        ? 'your own Sodax router wallet on Sonic'
        : 'Sodax’s Intents contract on Sonic'
      : `Sodax’s asset manager on ${CHAIN_NAMES[from.chain]}`;
  const steps = reset
    ? `two more Journear approvals: first your old ${from.symbol} allowance is set to 0, then the new one`
    : 'one more Journear approval';
  return `An ERC-20 on ${CHAIN_NAMES[from.chain]} needs an allowance for ${spender} first: ${steps}, then the ${flow}.`;
}

