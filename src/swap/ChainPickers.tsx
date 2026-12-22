// The swap page's network pickers: a source and a destination, listed from the route table (routes.ts). While every
// source has exactly one destination, as with Base and Stellar before Sonic, they show as the one two-way switch the page
// has always had: "Base → Stellar" / "Stellar → Base". A network in `closed` stays in the list but can't be picked, and a
// line under the pickers names it. Rendered in test/chain-pickers.test.ts.
import { closedChainsLine } from '../sodax/mainnetDemo';
import { CHAIN_NAMES, PAGE_CHAINS, type DemoChain } from '../sodax/tokens';
import { pickDestination, pickSource, type PickedPair } from './flow';
import { destinationChains, sourceChains } from '../sodax/routes';

/**
 * The group labels of the source and destination pickers, read by screen readers and shown before the buttons (styles.css), for when the
 * page offers more than two networks, as it does since Sonic (S6). The Tech Lead's words (2026-12-21).
 */
export const PICKER_LABELS = { source: 'From', destination: 'To' } as const;

/** The id of the line naming the networks that aren't available yet: the pickers point to it for screen readers. */
const NOTE_ID = 'closed-chains';

export function ChainPickers({
  pair,
  disabled,
  onPick,
  chains = PAGE_CHAINS,
  open = [],
  closed = [],
}: {
  pair: PickedPair;
  disabled: boolean;
  onPick(p: PickedPair): void;
  chains?: readonly DemoChain[];
  /** The route gates open now (routes.ts USDT_GATE): a gated route's networks are listed only once it is open. */
  open?: readonly string[];
  /** The networks shown but not available yet (src/sodax/mainnetDemo.ts closedChains). */
  closed?: readonly DemoChain[];
}) {
  // Every pick, and the pair it falls back to, stays among the networks that are open.
  const usable = chains.filter((c) => !closed.includes(c));
  const openSources = sourceChains(usable, open);
  const openDestinations = destinationChains(pair.from.chain, usable, open);
  const sources = sourceChains(chains, open);
  const destinations = destinationChains(pair.from.chain, chains, open);
  const twoWay = sources.every((c) => destinationChains(c, chains, open).length === 1);
  const pick = (next: PickedPair) => {
    if (next.from.id !== pair.from.id || next.to.id !== pair.to.id) onPick(next);
  };
  const note = closedChainsLine(closed);
  const noteLine = note ? (
    <p id={NOTE_ID} className="muted small seg-note">
      {note}
    </p>
  ) : null;
  const describedBy = note ? NOTE_ID : undefined;
  if (twoWay) {
    const direction = (
      <div className="seg" role="group" aria-label="Direction" aria-describedby={describedBy}>
        {sources.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={pair.from.chain === c}
            disabled={disabled || !openSources.includes(c)}
            onClick={() => c !== pair.from.chain && pick(pickSource(pair, c, usable, open))}
          >
            {`${CHAIN_NAMES[c]} → ${CHAIN_NAMES[destinationChains(c, chains, open)[0]!]}`}
          </button>
        ))}
      </div>
    );
    return noteLine ? (
      <>
        {direction}
        {noteLine}
      </>
    ) : (
      direction
    );
  }
  return (
    <>
      <ChainSeg
        label={PICKER_LABELS.source}
        chains={sources}
        available={openSources}
        describedBy={describedBy}
        value={pair.from.chain}
        disabled={disabled}
        onPick={(c) => pick(pickSource(pair, c, usable, open))}
      />
      <ChainSeg
        label={PICKER_LABELS.destination}
        chains={destinations}
        available={openDestinations}
        describedBy={describedBy}
        value={pair.to.chain}
        disabled={disabled}
        onPick={(c) => pick(pickDestination(pair, c, usable, open))}
      />
      {noteLine}
    </>
  );
}

function ChainSeg(props: {
  label: string;
  chains: DemoChain[];
  /** Those of `chains` that can be picked. */
  available: readonly DemoChain[];
  describedBy: string | undefined;
  value: DemoChain;
  disabled: boolean;
  onPick(c: DemoChain): void;
}) {
  return (
    <div className="seg" role="group" aria-label={props.label} aria-describedby={props.describedBy}>
      {props.chains.map((c) => (
        <button
          key={c}
          type="button"
          aria-pressed={props.value === c}
          disabled={props.disabled || !props.available.includes(c)}
          onClick={() => c !== props.value && props.onPick(c)}
        >
          {CHAIN_NAMES[c]}
        </button>
      ))}
    </div>
  );
}
