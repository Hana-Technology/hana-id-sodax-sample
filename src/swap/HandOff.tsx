import { Fold } from '../ui/Fold';
import type { Tracking } from './tracker';

// After the source transaction is sent, the page hands it to Sodax. When Sodax can't be reached or doesn't take it, the
// line says what that means for the user (the transaction is already sent, and the status keeps checking either way:
// tracker.ts polls whatever submit answered) and keeps Sodax's own words folded under it.

/** What the step says once the submit failed. */
export const HANDED_OFF_ANYWAY = 'Your transaction is already sent, so the funds have left this wallet. The page keeps checking.';

export interface HandOffLine {
  text: string;
  /** Sodax's own words (and code); null when there are none. */
  detail: string | null;
}

/** The line for a hand-off that failed, or null while it runs and once Sodax has it. */
export function handOffProblem(t: Tracking): HandOffLine | null {
  const s = t.submit;
  if (s.status === 'error') return { text: `Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`, detail: s.message ? `Details: ${s.message}` : null };
  if (s.status === 'done' && !s.result.ok) return { text: `Sodax didn’t take it. ${HANDED_OFF_ANYWAY}`, detail: `Sodax said: ${s.result.message} (code ${s.result.code})` };
  return null;
}

export function HandOffProblem({ tracking }: { tracking: Tracking }) {
  const line = handOffProblem(tracking);
  if (!line) return null;
  return (
    <>
      {line.text}
      {line.detail ? (
        <Fold summary="Details">
          <div className="details">
            <span>{line.detail}</span>
          </div>
        </Fold>
      ) : null}
    </>
  );
}
