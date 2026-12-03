// The "What just happened" log: a small store the page's observers write to (src/demo/observers.tsx) and the widget
// writes its own steps to. Every entry comes from something that really happened on the page: a fetch that answered,
// a file the browser downloaded, an element added to the page, a list the kit rendered, a wallet's answer.
import { useSyncExternalStore } from 'react';

/** Who did it: the stand-in portal, the stand-in widget, Sodax's wallet kit, Journear Passport, or the browser. */
export type Actor = 'portal' | 'widget' | 'kit' | 'journear' | 'browser';

export type LogEntry = {
  id: number;
  at: number;
  actor: Actor;
  text: string;
  /** Optional detail, shown in monospace under the text (fields, file names, an address). */
  detail?: string;
  tone?: 'good' | 'warn';
};

let entries: LogEntry[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

/** Adds an entry. `at` (a time in ms) places it where it happened, for an event reported a little later. */
export function log(actor: Actor, text: string, extra: { detail?: string; tone?: LogEntry['tone']; at?: number } = {}): void {
  const { at = Date.now(), ...rest } = extra;
  entries = [...entries, { id: nextId++, at, actor, text, ...rest }].sort((a, b) => a.at - b.at || a.id - b.id);
  for (const l of listeners) l();
}

export function clearLog(): void {
  entries = [];
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The entries as they are now (for tests). */
export const logEntries = (): readonly LogEntry[] => entries;

export const useLog = (): readonly LogEntry[] => useSyncExternalStore(subscribe, () => entries);

/** `0x1234…abcd`, `GABC…WXYZ`: enough to recognise, short enough to read aloud. */
export const short = (s: string, head = 6, tail = 4): string => (s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`);

/** A publishable key as the portal shows it: its kind and its last characters. */
export const truncateKey = (key: string): string => {
  if (!key) return '(none set)';
  const kind = /^pk_(test|live)_/.exec(key)?.[0] ?? '';
  return `${kind}…${key.slice(-4)}`;
};
