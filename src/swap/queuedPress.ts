import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * How long a press waits once the wallet is there. Journear's prepared window can be used for 8 seconds from then, and
 * the SDK still asks the chain for the gas and the nonce after the press goes on.
 */
export const PRESS_WAIT_MS = 6_000;

/** What `client.prepareApproval()` gives: `cancel()` closes the window if no request used it. */
type Ticket = { cancel(): void };

/**
 * A press on Swap or Bridge while the signed-in user's wallet is still on its way: it goes on by itself, once, when the
 * transaction is built, and only for what the form showed at the press. Anything else drops it and closes its window.
 */
export function useQueuedPress(now: {
  /** What the form shows. Another value drops the press. */
  form: string;
  /** The signed-in user's wallet, or null while there is none. */
  wallet: string | null;
  walletLoading: boolean;
  /** Something the user has to see to first. */
  blocked: boolean;
  /** Sends what was built, once it can be sent. */
  send: (() => Promise<unknown> | undefined) | null;
  onLate(): void;
}) {
  const held = useRef<{ form: string; wallet: string | null; window: Ticket } | null>(null);
  const [queued, setQueued] = useState(false);
  const take = useCallback(() => {
    const press = held.current;
    held.current = null;
    setQueued(false);
    return press;
  }, []);
  const drop = useCallback(() => take()?.window.cancel(), [take]);
  const { form, wallet, walletLoading, blocked, send, onLate } = now;

  // After every render: the press is judged against what the page shows now.
  useEffect(() => {
    const press = held.current;
    if (!press) return;
    const otherWallet = press.wallet !== null && press.wallet !== wallet;
    if (press.form !== form || otherWallet || (!wallet && !walletLoading) || blocked) return drop();
    press.wallet = wallet;
    if (!send) return;
    const { window } = take()!;
    void Promise.resolve(send()).catch(() => {}).finally(() => window.cancel());
  });
  useEffect(() => {
    if (!queued || !wallet) return;
    const t = setTimeout(() => {
      const press = take();
      if (!press) return; // just sent
      press.window.cancel();
      onLate();
    }, PRESS_WAIT_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the time runs from the moment the wallet is there
  }, [queued, wallet]);
  useEffect(() => drop, [drop]);

  /** In the click: `open` opens Journear's window. */
  const queue = (open: () => Ticket) => {
    if (held.current) return;
    held.current = { form, wallet: null, window: open() };
    setQueued(true);
  };
  return { queued, queue };
}
