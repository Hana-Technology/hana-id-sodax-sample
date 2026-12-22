// Swaps and bridges handed to Journear's window, kept outside the page: the transaction may go out after the user has
// opened another page, changed account or reloaded. Its hash is kept for the wallet that sent it and handed to Sodax at
// once, and the swap page picks it up when it shows that wallet again.
//
// The tab that sent it keeps it in memory. A copy goes to localStorage (src/swap/sentStore.ts), one entry per
// transaction, so a reload or another tab finds it too, and no tab overwrites another's. Without storage only the
// memory is left.
import { useSyncExternalStore } from 'react';
import { maybeSent } from '../hana/errors';
import { dropRecord, dropOldRecords, hasRecord, readRecords, writeRecord, type SentForm } from './sentStore';
import { submitOnce, type StartArgs } from './tracker';

export type { SentForm } from './sentStore';

export type SentJob = { id: string; at: number; wallet: string; form: SentForm } & (
  | { status: 'signing' }
  | { status: 'sent'; args: StartArgs }
  /** It failed in a way that doesn't say whether the transaction went out (`maybeSent`). */
  | { status: 'unsure'; error: unknown }
  /** Started before a reload, or in another tab, and no hash is known (yet): it may have gone out or not. */
  | { status: 'unknown' }
);

/** This tab's own, and whether storage took a copy. */
const own = new Map<string, { job: SentJob; stored: boolean }>();
const listeners = new Set<() => void>();

dropOldRecords(); // once, when the page loads

const changed = () => {
  for (const l of [...listeners]) l();
};

function set(job: SentJob) {
  own.set(job.id, { job, stored: writeRecord(job.wallet, job.id, { at: job.at, form: job.form, args: job.status === 'sent' ? job.args : null }) });
  changed();
}

/** Follows a send for `wallet`; `argsFor` is called with the hash, when there is one. */
export function follow(wallet: string, form: SentForm, sending: Promise<string>, argsFor: (hash: string) => StartArgs): void {
  const at = Date.now();
  const base = { id: `${at}-${Math.random().toString(36).slice(2)}`, at, wallet, form };
  dropOldRecords();
  set({ ...base, status: 'signing' });
  sending.then(
    (hash) => {
      const job: SentJob = { ...base, status: 'sent', args: argsFor(hash) };
      set(job);
      handOver(job);
    },
    (error: unknown) => (maybeSent(error) ? set({ ...base, status: 'unsure', error }) : forget(base)),
  );
}

/** Hands a sent transaction to Sodax, once; from then on a reload only has to follow it. */
export function handOver(job: SentJob): void {
  if (job.status !== 'sent') return;
  submitOnce(job.args).then(
    (r) => {
      if (r.ok && hasRecord(job.wallet, job.id)) writeRecord(job.wallet, job.id, { at: job.at, form: job.form, args: { ...job.args, built: { chain: job.args.built.chain }, handedOver: true } });
    },
    () => {}, // the page shows a failure, from the same promise
  );
}

/** It arrived, was refused, or the user is done with it: in every tab. */
export function forget({ wallet, id }: Pick<SentJob, 'wallet' | 'id'>): void {
  own.delete(id);
  dropRecord(wallet, id);
  changed();
}

/** What `wallet` last sent and isn't done with, or null: this tab's own first, then the oldest. */
export function currentJob(wallet: string): SentJob | null {
  for (const [id, { job, stored }] of own) {
    // Another tab was told it is done with; one still in this tab's window stays.
    if (stored && job.status !== 'signing' && !hasRecord(job.wallet, id)) own.delete(id);
    else if (job.wallet === wallet) return job;
  }
  return readRecords(wallet)[0] ?? null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l); // another tab's changes
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};

/** What `wallet` last sent from this page, until it arrives or the user starts a new one. */
export function useSent(wallet: string): SentJob | null {
  const read = () => currentJob(wallet);
  return useSyncExternalStore(subscribe, read, () => null);
}
