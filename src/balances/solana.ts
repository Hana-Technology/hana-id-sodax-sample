// Balances on Solana mainnet: SOL, and Circle's USDC in the wallet's associated token account. Read-only, any address,
// straight from a public JSON-RPC node (PublicNode by default, SOLANA_MAINNET in config.ts).
//
// One `getMultipleAccounts` call reads the wallet and its associated token account for each mint (computed here, the
// address every wallet and Sodax pay USDC to). PublicNode refuses the indexed calls without a personal token
// (`getTokenAccountsByOwner`, and `getTokenAccountBalance` too: "Indexed requests require a personal token"), so the
// page reads the accounts themselves. USDC held in another token account of the same wallet isn't counted.
//
// Solana specifics a partner has to show:
// - A wallet can't hold USDC until its token account exists. Opening it costs the payer about 0.002 SOL of rent; the
//   first USDC sent to a new wallet pays that. "No token account" is not an error: the balance is 0.
// - SOL can't be left between 0 and the rent-exempt minimum (SOLANA_RENT_EXEMPT_LAMPORTS), so a spend keeps that
//   much back (GAS_RESERVE in src/sodax/limits.ts).
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { base58 } from '@scure/base';
import { SOLANA_MAINNET } from '../hana/config';
import { tokensOn, type DemoToken } from '../sodax/tokens';
import { parseIntegerAmount } from '../sodax/format';
import { postJson, type JsonPost } from './post';

/** The classic Token program, which Circle's USDC mint belongs to. */
export const SOLANA_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
/** The Associated Token Account program. */
export const SOLANA_ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
/** The rent-exempt minimum of a plain wallet account (0 bytes of data): 0.00089088 SOL. */
export const SOLANA_RENT_EXEMPT_LAMPORTS = 890_880n;

const PDA_MARKER = new TextEncoder().encode('ProgramDerivedAddress');

/** A Solana address: base58 of exactly 32 bytes. */
export function isSolanaAddress(text: string): boolean {
  try {
    return base58.decode(text).length === 32;
  } catch {
    return false;
  }
}

/** Whether 32 bytes are a point on the Ed25519 curve, decided as @solana/web3.js does (the same @noble/curves call). */
function onCurve(b: Uint8Array): boolean {
  try {
    ed25519.Point.fromHex(b);
    return true;
  } catch {
    return false;
  }
}

/** The program-derived address of `seeds` under `program`: the first bump from 255 down whose hash is off the curve. */
function programAddress(seeds: readonly Uint8Array[], program: Uint8Array): Uint8Array {
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds, Uint8Array.of(bump), program, PDA_MARKER];
    const buf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) buf.set(p, (at += p.length) - p.length);
    const h = sha256(buf);
    if (!onCurve(h)) return h;
  }
  throw new Error('No program-derived address for these seeds');
}

/** `wallet`'s associated token account for `mint` under the classic Token program. Throws for a malformed address. */
export function associatedTokenAccount(wallet: string, mint: string): string {
  if (!isSolanaAddress(wallet) || !isSolanaAddress(mint)) throw new Error('A Solana address is base58 of 32 bytes');
  return base58.encode(programAddress([base58.decode(wallet), base58.decode(SOLANA_TOKEN_PROGRAM), base58.decode(mint)], base58.decode(SOLANA_ATA_PROGRAM)));
}

export interface SolanaTokenBalance {
  /** Whether the wallet's token account for the mint exists (false: the balance is 0 and the first payment opens it). */
  account: boolean;
  amount: bigint;
}

export interface SolanaBalances {
  /** Token id → whether its account exists, and the amount in smallest units (SOL's account is the wallet itself). */
  balances: Map<string, SolanaTokenBalance>;
  /** SOL the wallet can spend without dropping below the rent-exempt minimum; 0 for an empty wallet. */
  spendableSol: bigint;
}

/** A JSON-RPC answer, as the node sends it. */
interface RpcAnswer {
  result?: unknown;
  error?: { code?: number; message?: string };
}

/** One account in a jsonParsed `getMultipleAccounts` answer (null: no such account). */
interface ParsedAccount {
  lamports?: unknown;
  owner?: unknown;
  data?: { program?: unknown; parsed?: { type?: unknown; info?: { mint?: unknown; owner?: unknown; tokenAmount?: { amount?: unknown; decimals?: unknown } } } } | unknown[];
}

const malformed = () => new Error('Solana node sent a malformed getMultipleAccounts answer');

/**
 * SOL and every token of `tokens` for `address`, in one `getMultipleAccounts` call to a Solana JSON-RPC node (`post`;
 * the page's default is PublicNode). Throws for a malformed address, a node error or an answer of the wrong shape; a
 * wallet or token account that doesn't exist is a 0 balance.
 */
export async function readSolanaBalances(address: string, tokens: DemoToken[] = tokensOn('solana'), post: JsonPost = postJson(SOLANA_MAINNET.rpcUrl, 'Solana node')): Promise<SolanaBalances> {
  if (!isSolanaAddress(address)) throw new Error('Not a Solana address');
  const native = tokens.filter((t) => t.kind === 'solana-native');
  const spl = tokens.filter((t) => t.kind === 'solana-token');
  if (native.length + spl.length !== tokens.length) throw new Error('Not a Solana token list');
  const accounts = [address, ...spl.map((t) => associatedTokenAccount(address, t.mint!))];
  const { status, json: answer } = await post({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [accounts, { encoding: 'jsonParsed', commitment: 'confirmed' }] });
  const json = (answer ?? {}) as RpcAnswer;
  if (json.error) throw new Error(`Solana node refused getMultipleAccounts: ${json.error.message ?? 'no message'}`);
  if (status !== 200) throw new Error(`Solana node answered ${status}`);
  const value = (json.result as { value?: unknown } | undefined)?.value;
  if (!Array.isArray(value) || value.length !== accounts.length) throw malformed();
  // Only null means "no such account"; anything else that isn't an account object is a node fault.
  for (const a of value) if (a !== null && (typeof a !== 'object' || Array.isArray(a))) throw malformed();
  // The length is checked above, so every index below is present.
  const wallet = value[0] as ParsedAccount | null;
  const tokenAccounts = value.slice(1) as (ParsedAccount | null)[];

  const balances = new Map<string, SolanaTokenBalance>();
  let lamports = 0n;
  if (wallet !== null) {
    if (typeof wallet.lamports !== 'number' || !Number.isSafeInteger(wallet.lamports) || wallet.lamports < 0) throw malformed();
    lamports = BigInt(wallet.lamports);
  }
  for (const t of native) balances.set(t.id, { account: wallet !== null, amount: lamports });

  spl.forEach((t, i) => {
    const a = tokenAccounts[i] as ParsedAccount | null;
    if (a === null) return void balances.set(t.id, { account: false, amount: 0n });
    const data = Array.isArray(a.data) ? undefined : (a.data as Exclude<ParsedAccount['data'], unknown[]>);
    const info = data?.parsed?.info;
    // The address is derived from the wallet and the mint, so anything else at it is a node fault: refuse, don't guess.
    if (a.owner !== SOLANA_TOKEN_PROGRAM || data?.parsed?.type !== 'account' || info?.mint !== t.mint || info?.owner !== address) throw malformed();
    if (typeof info.tokenAmount?.amount !== 'string' || info.tokenAmount.decimals !== t.decimals) throw malformed();
    balances.set(t.id, { account: true, amount: parseIntegerAmount(info.tokenAmount.amount) });
  });
  return { balances, spendableSol: lamports > SOLANA_RENT_EXEMPT_LAMPORTS ? lamports - SOLANA_RENT_EXEMPT_LAMPORTS : 0n };
}
