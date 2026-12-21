import type { Tracking } from './tracker';

// The "Hand it to Sodax" step after the source transaction is sent. When Sodax can't be reached or doesn't take it, the
// line says what that means for the user (the transaction is already sent, and the status keeps checking either way:
// tracker.ts polls whatever submit answered) and keeps Sodax's own words in the small print under it.

/** What the step says once the submit failed, before the small print. */
export const HANDED_OFF_ANYWAY = 'Your transaction is already sent, so the funds have left this wallet. The status below keeps checking.';

export interface HandOffLine {
  text: string;
  /** Sodax's own words (and code), for the small print; null when there are none. */
  detail: string | null;
}

export function handOffLine(t: Tracking | null, isBridge: boolean): HandOffLine {
  if (!t) return { text: 'Sodax’s relay takes the sent transaction to its hub.', detail: null };
  const s = t.submit;
  if (s.status === 'running') return { text: 'Submitting to Sodax…', detail: null };
  if (s.status === 'error') return { text: `Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`, detail: s.message ? `Details: ${s.message}` : null };
  if (s.result.ok)
    return {
      text:
        s.result.via === 'hub'
          ? isBridge
            ? 'Sent on Sonic, Sodax’s hub: nothing to relay.'
            : 'Sent on Sonic, Sodax’s hub: this page asked the solver to fill it.'
          : s.result.via === 'backend'
          ? isBridge
            ? 'Sodax’s backend took it and relays it to the hub.'
            : 'Sodax’s backend took it (it relays and asks the solver).'
          : 'Relayed from this page (Sodax’s backend didn’t take it).',
      detail: null,
    };
  return { text: `Sodax didn’t take it. ${HANDED_OFF_ANYWAY}`, detail: `Sodax said: ${s.result.message} (code ${s.result.code})` };
}

/** The step's body: the line, then Sodax's words in small print (`.details`, as in the error notices). */
export function HandOffText({ tracking, isBridge }: { tracking: Tracking | null; isBridge: boolean }) {
  const { text, detail } = handOffLine(tracking, isBridge);
  return (
    <>
      {text}
      {detail ? (
        <div className="details">
          <span>{detail}</span>
        </div>
      ) : null}
    </>
  );
}
