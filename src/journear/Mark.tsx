import { MARK_CHEVRON, MARK_FRAME, MARK_MIN_SIZE, MARK_VIEWBOX } from './brand';

/**
 * The Journear mark, inline: the frame takes --jp-primary and the chevron --jp-accent (src/journear/journear.css), so it
 * follows the light and dark schemes without a second file. Decorative unless given a label.
 */
export function JournearMark({ size = MARK_MIN_SIZE, label }: { size?: number; label?: string }) {
  const h = Math.max(MARK_MIN_SIZE, size);
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true, focusable: 'false' as const };
  const f = MARK_FRAME;
  return (
    <svg className="jp-mark" xmlns="http://www.w3.org/2000/svg" viewBox={MARK_VIEWBOX} width={Math.round(h * 1.06)} height={h} {...a11y}>
      <rect x={f.x} y={f.y} width={f.width} height={f.height} rx={f.rx} fill="none" stroke="var(--jp-primary)" strokeWidth={f.strokeWidth} />
      <path
        d={MARK_CHEVRON.paths[0]}
        fill="none"
        stroke="var(--jp-accent)"
        strokeWidth={MARK_CHEVRON.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d={MARK_CHEVRON.paths[1]} stroke="var(--jp-accent)" strokeWidth={MARK_CHEVRON.strokeWidth} strokeLinecap="round" />
    </svg>
  );
}
