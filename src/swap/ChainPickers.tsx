// The swap page's network pickers: a source and a destination, listed from the route table (routes.ts). While every
// source has exactly one destination, as with Base and Stellar before Sonic, they show as the one two-way switch the page
// has always had: "Base → Stellar" / "Stellar → Base". Rendered in test/chain-pickers.test.ts.
import { CHAIN_NAMES, PAGE_CHAINS, type DemoChain } from '../tokens';
import { pickDestination, pickSource, type PickedPair } from './flow';
import { destinationChains, sourceChains } from './routes';

/**
 * WORDING NEEDED (Tech Lead, M7): the group labels of the source and destination pickers, for when the page offers
 * more than two networks (PAGE_CHAINS). Rendered since Sonic joined (S6), as the groups' screen-reader labels only:
 * no button shows them. Until the Tech Lead words them, they read as these placeholders.
 */
export const PICKER_WORDING_NEEDED = { source: '[wording needed: source network]', destination: '[wording needed: destination network]' } as const;

export function ChainPickers({ pair, disabled, onPick, chains = PAGE_CHAINS }: { pair: PickedPair; disabled: boolean; onPick(p: PickedPair): void; chains?: readonly DemoChain[] }) {
  const sources = sourceChains(chains);
  const destinations = destinationChains(pair.from.chain, chains);
  const twoWay = sources.every((c) => destinationChains(c, chains).length === 1);
  const pick = (next: PickedPair) => {
    if (next.from.id !== pair.from.id || next.to.id !== pair.to.id) onPick(next);
  };
  if (twoWay)
    return (
      <div className="seg" role="group" aria-label="Direction">
        {sources.map((c) => (
          <button key={c} type="button" aria-pressed={pair.from.chain === c} disabled={disabled} onClick={() => c !== pair.from.chain && pick(pickSource(pair, c, chains))}>
            {`${CHAIN_NAMES[c]} → ${CHAIN_NAMES[destinationChains(c, chains)[0]!]}`}
          </button>
        ))}
      </div>
    );
  return (
    <>
      <ChainSeg label={PICKER_WORDING_NEEDED.source} chains={sources} value={pair.from.chain} disabled={disabled} onPick={(c) => pick(pickSource(pair, c, chains))} />
      <ChainSeg label={PICKER_WORDING_NEEDED.destination} chains={destinations} value={pair.to.chain} disabled={disabled} onPick={(c) => pick(pickDestination(pair, c, chains))} />
    </>
  );
}

function ChainSeg(props: { label: string; chains: DemoChain[]; value: DemoChain; disabled: boolean; onPick(c: DemoChain): void }) {
  return (
    <div className="seg" role="group" aria-label={props.label}>
      {props.chains.map((c) => (
        <button key={c} type="button" aria-pressed={props.value === c} disabled={props.disabled} onClick={() => c !== props.value && props.onPick(c)}>
          {CHAIN_NAMES[c]}
        </button>
      ))}
    </div>
  );
}
