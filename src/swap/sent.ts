// Swaps and bridges handed to Journear's window, kept outside the page: the transaction may go out after the user has
// opened another page or changed account. Its hash is kept for the wallet that sent it and handed to Sodax at once, and
// the swap page picks it up when it shows that wallet again. In memory only: a reload forgets it.
import { useSyncExternalStore } from 'react';
import { maybeSent } from '../hana/errors';
import type { FlowMode } from './flow';
import { submitOnce, type StartArgs } from './tracker';

/** What the form showed when it was sent, to show it again. */
export interface SentForm {
  fromId: string;
  toId: string;
  amountText: string;
  flow: FlowMode;
}

export type SentJob = { form: SentForm } & (
  | { status: 'signing' }
  | { status: 'sent'; args: StartArgs }
  /** It failed in a way that doesn't say whether the transaction went out (`maybeSent`). */
  | { status: 'unsure'; error: unknown }
);

const jobs = new Map<string, SentJob>();
const listeners = new Set<() => void>();

function set(wallet: string, job: SentJob | null) {
  if (job) jobs.set(wallet, job);
  else jobs.delete(wallet);
  for (const l of [...listeners]) l();
}

/** Follows a send for `wallet`; `argsFor` is called with the hash, when there is one. */
export function follow(wallet: string, form: SentForm, sending: Promise<string>, argsFor: (hash: string) => StartArgs): void {
  set(wallet, { form, status: 'signing' });
  sending.then(
    (hash) => {
      const args = argsFor(hash);
      submitOnce(args).catch(() => {}); // the page shows a failure, from the same promise
      set(wallet, { form, status: 'sent', args });
    },
    (error: unknown) => set(wallet, maybeSent(error) ? { form, status: 'unsure', error } : null),
  );
}

/** Whether `wallet` has a send that is open, or not dealt with yet. */
export const isFollowed = (wallet: string): boolean => jobs.has(wallet);

export const forget = (wallet: string): void => {
  if (jobs.has(wallet)) set(wallet, null);
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** What `wallet` last sent from this page, until it arrives or the user starts a new one. */
export function useSent(wallet: string): SentJob | null {
  const read = () => jobs.get(wallet) ?? null;
  return useSyncExternalStore(subscribe, read, read);
}
