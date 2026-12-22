// The swap page's network pickers: a source and a destination, listed from the route table (routes.ts). While every
// source has exactly one destination, as with Base and Stellar before Sonic, they show as the one two-way switch the page
// has always had: "Base → Stellar" / "Stellar → Base". Rendered in test/chain-pickers.test.ts.
import { CHAIN_NAMES, PAGE_CHAINS, type DemoChain } from '../tokens';
import { pickDestination, pickSource, type PickedPair } from './flow';
import { destinationChains, sourceChains } from './routes';

/**
 * The group labels of the source and destination pickers, read by screen readers (no button shows them), for when the
 * page offers more than two networks, as it does since Sonic (S6). The Tech Lead's words (2026-12-21).
 */
export const PICKER_LABELS = { source: 'From', destination: 'To' } as const;

export function ChainPickers({
  pair,
  disabled,
  onPick,
  chains = PAGE_CHAINS,
  open = [],
}: {
  pair: PickedPair;
  disabled: boolean;
  onPick(p: PickedPair): void;
  chains?: readonly DemoChain[];
  /** The route gates open now (routes.ts USDT_GATE): a gated route's networks are listed only once it is open. */
  open?: readonly string[];
}) {
  const sources = sourceChains(chains, open);
  const destinations = destinationChains(pair.from.chain, chains, open);
  const twoWay = sources.every((c) => destinationChains(c, chains, open).length === 1);
  const pick = (next: PickedPair) => {
    if (next.from.id !== pair.from.id || next.to.id !== pair.to.id) onPick(next);
  };
  if (twoWay)
    return (
      <div className="seg" role="group" aria-label="Direction">
        {sources.map((c) => (
          <button key={c} type="button" aria-pressed={pair.from.chain === c} disabled={disabled} onClick={() => c !== pair.from.chain && pick(pickSource(pair, c, chains, open))}>
            {`${CHAIN_NAMES[c]} → ${CHAIN_NAMES[destinationChains(c, chains, open)[0]!]}`}
          </button>
        ))}
      </div>
    );
  return (
    <>
      <ChainSeg label={PICKER_LABELS.source} chains={sources} value={pair.from.chain} disabled={disabled} onPick={(c) => pick(pickSource(pair, c, chains, open))} />
      <ChainSeg label={PICKER_LABELS.destination} chains={destinations} value={pair.to.chain} disabled={disabled} onPick={(c) => pick(pickDestination(pair, c, chains, open))} />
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
