/** The session's state as the top bar shows it: idle (signed out), busy (starting, signing in), good, bad. */
export type ChipTone = 'idle' | 'busy' | 'good' | 'bad';

const BADGE: Record<ChipTone, string> = {
  idle: 'jp-badge',
  busy: 'jp-badge jp-badge-info',
  good: 'jp-badge jp-badge-success',
  bad: 'jp-badge jp-badge-danger',
};

/** The Journear Passport session chip (.jp-badge with a status dot), in its own .jp-scope inside the partner's top bar. */
export function StatusChip({ label, tone }: { label: string; tone: ChipTone }) {
  return (
    <span className="jp-scope jp-chip">
      <span className={BADGE[tone]} data-tone={tone} role="status">
        <span className="dot" aria-hidden />
        {label}
      </span>
    </span>
  );
}
