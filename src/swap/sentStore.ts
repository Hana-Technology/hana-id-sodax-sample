// The copy of a sent swap or bridge in this site's localStorage. Only what is needed to find it again: what the form
// showed, when, the transaction's hash, the destination balance before it, and, until Sodax has taken it, the data Sodax
// needs for it (all of it public: it is in the transaction). No key, token or email address.
//
// What is read back is not trusted: an entry that is broken, or older than SENT_KEPT_MS, is ignored.
import type { Intent } from '@sodax/sdk';
import { parseAmount } from '../sodax/format';
import { isEvmChain, PAGE_TOKENS, type DemoChain } from '../sodax/tokens';
import { flowMode, pairKey, type FlowMode } from './flow';
import type { SentJob } from './sent';
import type { StartArgs } from './tracker';

/** How long an entry counts: a day, far longer than a swap or a bridge takes. */
export const SENT_KEPT_MS = 24 * 60 * 60_000;

/** What the form showed when it was sent, to show it again. */
export interface SentForm {
  fromId: string;
  toId: string;
  amountText: string;
  flow: FlowMode;
}

interface Entry {
  at: number;
  form: SentForm;
  /** Null until the hash is known. */
  args: StartArgs | null;
}

const PREFIX = 'sample.sent|';
const keyOf = (wallet: string, id: string) => `${PREFIX}${wallet}|${id}`;

function keys(prefix: string): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '').filter((k) => k.startsWith(prefix));
  } catch {
    return []; // storage blocked
  }
}

/** False when the browser didn't take it (storage blocked or full). */
export function writeRecord(wallet: string, id: string, { at, form, args }: Entry): boolean {
  try {
    const sent = args && { hash: args.srcTxHash, before: args.baseline, handOff: 'handedOver' in args ? null : handOffOf(args) };
    localStorage.setItem(keyOf(wallet, id), JSON.stringify({ at, form, sent }, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)));
    return true;
  } catch {
    dropRecord(wallet, id); // rather none than one that is out of date
    return false;
  }
}

export function dropRecord(wallet: string, id: string): void {
  try {
    localStorage.removeItem(keyOf(wallet, id));
  } catch {
    // Storage blocked: there is nothing to remove.
  }
}

/** Whether the entry is there; true when storage can't be read, which says nothing about it. */
export function hasRecord(wallet: string, id: string): boolean {
  try {
    return localStorage.getItem(keyOf(wallet, id)) !== null;
  } catch {
    return true;
  }
}

/** Removes every wallet's entries that are broken or too old. */
export function dropOldRecords(): void {
  for (const k of keys(PREFIX)) {
    const cut = k.lastIndexOf('|');
    if (!readRecord(k.slice(PREFIX.length, cut), k.slice(cut + 1))) dropRecord(k.slice(PREFIX.length, cut), k.slice(cut + 1));
  }
}

/** The good entries of `wallet`, oldest first. */
export const readRecords = (wallet: string): SentJob[] =>
  keys(keyOf(wallet, ''))
    .map((k) => readRecord(wallet, k.slice(k.lastIndexOf('|') + 1)))
    .filter((j) => j !== null)
    .sort((a, b) => a.at - b.at);

/** The same object while an entry says the same, so the page follows it once. */
const read = new Map<string, { raw: string; job: SentJob | null }>();

function readRecord(wallet: string, id: string): SentJob | null {
  const key = keyOf(wallet, id);
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    // Storage blocked.
  }
  if (raw === null) return null;
  const known = read.get(key);
  // Once the hash is known, all that changes is that Sodax has taken it.
  if (known && (known.raw === raw || known.job?.status === 'sent')) return known.job;
  let job: SentJob | null = null;
  try {
    job = parse(wallet, id, JSON.parse(raw));
  } catch {
    // Not JSON.
  }
  read.set(key, { raw, job });
  return job;
}

type Fields = Record<string, unknown>;
const fields = (v: unknown): Fields => (typeof v === 'object' && v !== null ? (v as Fields) : {});
const isHex = (v: unknown): v is `0x${string}` => typeof v === 'string' && /^0x[0-9a-f]*$/i.test(v);
const whole = (v: unknown): bigint | undefined => (typeof v === 'string' && /^\d{1,78}$/.test(v) ? BigInt(v) : undefined);

export function parse(wallet: string, id: string, v: unknown, now = Date.now()): SentJob | null {
  const { at, form: f, sent: s } = fields(v);
  // Either way: the computer's clock may have been set back since.
  if (typeof at !== 'number' || !(Math.abs(now - at) < SENT_KEPT_MS)) return null;
  const { fromId, toId, amountText, flow } = fields(f);
  const from = PAGE_TOKENS.find((t) => t.id === fromId);
  const to = PAGE_TOKENS.find((t) => t.id === toId);
  if (!from || !to || from.chain === to.chain || (flow !== 'swap' && flow !== 'bridge')) return null;
  if (flowMode(from, to, { pair: pairKey(from, to), mode: flow }) !== flow) return null;
  if (typeof amountText !== 'string' || amountText.length > 40 || !parseAmount(amountText, from.decimals)) return null;
  const form: SentForm = { fromId: from.id, toId: to.id, amountText, flow };
  const base = { id, at, wallet, form };
  if (s === null) return { ...base, status: 'unknown' };

  const { hash, before, handOff } = fields(s);
  if (typeof hash !== 'string' || !(isEvmChain(from.chain) ? /^0x[0-9a-f]{64}$/i : /^[0-9a-f]{64}$/i).test(hash)) return null;
  const rest = readHandOff(flow, from.chain, handOff);
  if (!rest) return { ...base, status: 'unknown' }; // whether Sodax has it can't be told
  const [, evm = '', stellar = ''] = wallet.split('|');
  const common = { srcTxHash: hash, srcAddress: isEvmChain(from.chain) ? evm : stellar, output: to, baseline: whole(before) };
  return { ...base, status: 'sent', args: { ...common, ...rest } };
}

const INTENT_NUMBERS = ['intentId', 'inputAmount', 'minOutputAmount', 'deadline', 'srcChain', 'dstChain'] as const;
const INTENT_HEX = ['creator', 'inputToken', 'outputToken', 'srcAddress', 'dstAddress', 'solver', 'data'] as const;

const handOffOf = (a: Exclude<StartArgs, { handedOver: true }>) => ({
  relayData: { address: a.built.relayData.address, payload: a.built.relayData.payload },
  ...(a.flow === 'swap' ? { intent: a.built.intent } : {}),
});

type HandOff = Pick<Extract<StartArgs, { flow: 'swap' }>, 'flow' | 'built'> | Pick<Extract<StartArgs, { flow: 'bridge' }>, 'flow' | 'built'>;

/** What Sodax still needs; `null` was written once Sodax had it all. Null when it can't be read. */
function readHandOff(flow: FlowMode, chain: DemoChain, v: unknown): HandOff | { flow: FlowMode; built: { chain: DemoChain }; handedOver: true } | null {
  if (v === null) return { flow, built: { chain }, handedOver: true };
  const { relayData, intent } = fields(v);
  const { address, payload } = fields(relayData);
  if (!isHex(address) || !isHex(payload)) return null;
  if (flow === 'bridge') return { flow, built: { chain, relayData: { address, payload } } };
  const i = fields(intent);
  const numbers = INTENT_NUMBERS.map((k) => [k, whole(i[k])] as const);
  if (numbers.some(([, n]) => n === undefined) || !INTENT_HEX.every((k) => isHex(i[k])) || typeof i.allowPartialFill !== 'boolean') return null;
  const checked = { ...Object.fromEntries(numbers), ...Object.fromEntries(INTENT_HEX.map((k) => [k, i[k]])), allowPartialFill: i.allowPartialFill };
  return { flow, built: { chain, relayData: { address, payload }, intent: checked as unknown as Intent } };
}
