// Amount and money formatting for balances and the swap form. Pure, so it is unit-tested.

/** `amount` (smallest units) as a decimal string with at most `maxFraction` digits, rounded down, trailing zeros cut. */
export function formatAmount(amount: bigint, decimals: number, maxFraction = 6): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  let fraction = (abs % base).toString().padStart(decimals, '0').slice(0, Math.min(maxFraction, decimals));
  fraction = fraction.replace(/0+$/, '');
  const wholeText = whole.toLocaleString('en-US');
  const text = fraction ? `${wholeText}.${fraction}` : wholeText;
  // A non-zero amount that rounds to "0" reads as empty; say it's tiny instead.
  if (abs > 0n && whole === 0n && !fraction) return `${negative ? '-' : ''}<0.${'0'.repeat(Math.max(0, Math.min(maxFraction, decimals) - 1))}1`;
  return negative ? `-${text}` : text;
}

/**
 * A user-typed decimal ("1.5", "0.002", ".5") in smallest units, or null if it isn't a plain positive-or-zero
 * number or has more fraction digits than the token allows.
 */
export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const [w = '', f = ''] = t.split('.');
  if (f.length > decimals) return null;
  return BigInt(w || '0') * 10n ** BigInt(decimals) + BigInt((f || '').padEnd(decimals, '0') || '0');
}

/** A node's whole-number amount string ("15808815", smallest units), as a bigint. Throws for anything else. */
export function parseIntegerAmount(text: string): bigint {
  if (!/^(0|[1-9]\d*)$/.test(text)) throw new Error(`Not a whole-number amount: ${text}`);
  return BigInt(text);
}

/** Horizon's "12.3456789" balance strings, in stroops (7 decimals). */
export function parseStellarAmount(text: string): bigint {
  const v = parseAmount(text, 7);
  if (v === null) throw new Error(`Not a Stellar amount: ${text}`);
  return v;
}

/** The amount as a JS number of whole tokens, for USD estimates only (never for amounts that are sent). */
export function toNumber(amount: bigint, decimals: number): number {
  return Number(amount) / 10 ** decimals;
}

/** "$1.23", "<$0.01", "$1,234.56". */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return '–';
  if (value > 0 && value < 0.01) return '<$0.01';
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "0x8335…2913" */
export function shortHex(hex: string, n = 4): string {
  return hex.length > 2 * n + 4 ? `${hex.slice(0, n + 2)}…${hex.slice(-n)}` : hex;
}

/** "GA5Z…KZVN" */
export function shortAccount(account: string, n = 4): string {
  return account.length > 2 * n + 1 ? `${account.slice(0, n)}…${account.slice(-n)}` : account;
}

/** `amount` as plain text for an input field: no grouping, every significant digit, trailing zeros cut. */
export function toInputText(amount: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = (amount / base).toString();
  const fraction = (amount % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}
