import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accountUrl, EXPLORER_NAMES, txUrl } from '../src/balances/links';
import type { JsonPost } from '../src/balances/post';
import { associatedTokenAccount, isSolanaAddress, readSolanaBalances, SOLANA_RENT_EXEMPT_LAMPORTS } from '../src/balances/solana';
import { SOLANA_MAINNET } from '../src/hana/config';

// Answers recorded from PublicNode's Solana mainnet RPC (read-only; test/fixtures/solana-rpc.json says when and how).
// The token-account addresses in it were computed with @solana/web3.js's findProgramAddressSync, so they also check
// this page's own derivation.
interface Recorded {
  request: { method: string; params: unknown[] };
  status: number;
  response: unknown;
}
const F = JSON.parse(readFileSync(new URL('./fixtures/solana-rpc.json', import.meta.url), 'utf8')) as {
  addresses: { funded: string; empty: string };
  tokenAccounts: { funded: string; empty: string };
  funded: Recorded;
  empty: Recorded;
  badAddress: Recorded;
  indexedRefused: Recorded;
};
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

/** A node that answers with `rec`, after checking the request is the one recorded. */
function replay(rec: Recorded, seen: unknown[] = []): JsonPost {
  return async (body) => {
    seen.push(body);
    expect(body).toEqual(rec.request);
    return { status: rec.status, json: structuredClone(rec.response) };
  };
}

/** A recorded answer with its token account edited (built, not recorded: dust and faults). */
function edited(edit: (account: { lamports: number; data: { parsed: { info: Record<string, unknown> & { tokenAmount: { amount: string; decimals: number } } } }; owner: string }, wallet: { lamports: number }) => void): Recorded {
  const rec = structuredClone(F.funded);
  const value = (rec.response as { result: { value: [{ lamports: number }, Parameters<typeof edit>[0]] } }).result.value;
  edit(value[1], value[0]);
  return rec;
}

describe('associatedTokenAccount', () => {
  it('matches @solana/web3.js for the recorded wallets', () => {
    expect(associatedTokenAccount(F.addresses.funded, USDC_MINT)).toBe(F.tokenAccounts.funded);
    expect(associatedTokenAccount(F.addresses.empty, USDC_MINT)).toBe(F.tokenAccounts.empty);
  });

  it('matches @solana/web3.js for a program, the System Program and another wallet', () => {
    expect(associatedTokenAccount('11111111111111111111111111111111', USDC_MINT)).toBe('HJt8Tjdsc9ms9i4WCZEzhzr4oyf3ANcdzXrNdLPFqm3M');
    expect(associatedTokenAccount('Dj9TPFLUsN9BmGMMC3GEbRb2Nuu3q5RMCQ7rzY8tg1Ww', USDC_MINT)).toBe('EiyYcHeonaax5m3BaUK55GkjevQrueatjCDaUoUQ7FJU');
    expect(associatedTokenAccount('AnCCJjheynmGqPp6Vgat9DTirGKD4CtQzP8cwTYV8qKH', USDC_MINT)).toBe('BN2gyK23wQaBvAapWHrdM4kNUCNygtVUXUnc8kSHB2qE');
  });

  it('refuses a malformed address', () => {
    expect(() => associatedTokenAccount('not-an-address', USDC_MINT)).toThrow(/32 bytes/);
    expect(() => associatedTokenAccount(F.addresses.funded, 'EPjF')).toThrow(/32 bytes/);
  });
});

describe('isSolanaAddress', () => {
  it('takes base58 of exactly 32 bytes', () => {
    expect(isSolanaAddress(F.addresses.funded)).toBe(true);
    expect(isSolanaAddress('11111111111111111111111111111111')).toBe(true);
    expect(isSolanaAddress('')).toBe(false);
    expect(isSolanaAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe(false);
    expect(isSolanaAddress('1111111111111111111111111111111')).toBe(false); // 31 bytes
    expect(isSolanaAddress('111111111111111111111111111111111')).toBe(false); // 33 bytes
  });
});

describe('readSolanaBalances, recorded answers', () => {
  it('reads SOL and USDC in one getMultipleAccounts call', async () => {
    const seen: unknown[] = [];
    const b = await readSolanaBalances(F.addresses.funded, undefined, replay(F.funded, seen));
    expect(seen).toHaveLength(1);
    const [wallet, tokenAccount] = (F.funded.response as { result: { value: [{ lamports: number }, { data: { parsed: { info: { tokenAmount: { amount: string } } } } }] } }).result.value;
    expect(b.balances.get('solana:SOL')).toEqual({ account: true, amount: BigInt(wallet.lamports) });
    expect(b.balances.get('solana:USDC')).toEqual({ account: true, amount: BigInt(tokenAccount.data.parsed.info.tokenAmount.amount) });
    expect(b.spendableSol).toBe(BigInt(wallet.lamports) - SOLANA_RENT_EXEMPT_LAMPORTS);
  });

  it('reads an empty wallet with no token account as 0, not an error', async () => {
    const b = await readSolanaBalances(F.addresses.empty, undefined, replay(F.empty));
    expect(b.balances.get('solana:SOL')).toEqual({ account: false, amount: 0n });
    expect(b.balances.get('solana:USDC')).toEqual({ account: false, amount: 0n });
    expect(b.spendableSol).toBe(0n);
  });

  it('passes on the node’s error', async () => {
    const post = replay({ ...F.badAddress, request: F.funded.request });
    await expect(readSolanaBalances(F.addresses.funded, undefined, post)).rejects.toThrow('Solana node refused getMultipleAccounts: Invalid param: Invalid');
  });

  it('passes on PublicNode’s refusal of an indexed call (HTTP 403 with a JSON-RPC error)', async () => {
    const post = replay({ ...F.indexedRefused, request: F.funded.request });
    await expect(readSolanaBalances(F.addresses.funded, undefined, post)).rejects.toThrow(/Indexed requests require a personal token/);
  });

  it('refuses a malformed address before any call', async () => {
    const seen: unknown[] = [];
    await expect(readSolanaBalances('not-an-address', undefined, replay(F.funded, seen))).rejects.toThrow('Not a Solana address');
    expect(seen).toHaveLength(0);
  });
});

describe('readSolanaBalances, built from the recorded shape', () => {
  it('reads dust exactly, and keeps no SOL spendable under the rent-exempt minimum', async () => {
    const rec = edited((a, w) => {
      a.data.parsed.info.tokenAmount.amount = '1';
      w.lamports = 890_881;
    });
    const b = await readSolanaBalances(F.addresses.funded, undefined, replay(rec));
    expect(b.balances.get('solana:USDC')).toEqual({ account: true, amount: 1n });
    expect(b.balances.get('solana:SOL')!.amount).toBe(890_881n);
    expect(b.spendableSol).toBe(1n);
    const below = edited((_, w) => (w.lamports = 5_000));
    expect((await readSolanaBalances(F.addresses.funded, undefined, replay(below))).spendableSol).toBe(0n);
  });

  it('reads a token account with no SOL in the wallet (an unfunded wallet that was paid USDC)', async () => {
    const rec = structuredClone(F.funded);
    (rec.response as { result: { value: unknown[] } }).result.value[0] = null;
    const b = await readSolanaBalances(F.addresses.funded, undefined, replay(rec));
    expect(b.balances.get('solana:SOL')).toEqual({ account: false, amount: 0n });
    expect(b.balances.get('solana:USDC')!.account).toBe(true);
  });

  it('refuses a token account for another mint, another owner, another program or other decimals', async () => {
    const faults = [
      edited((a) => (a.data.parsed.info.mint = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')),
      edited((a) => (a.data.parsed.info.owner = F.addresses.empty)),
      edited((a) => (a.owner = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')),
      edited((a) => (a.data.parsed.info.tokenAmount.decimals = 9)),
      edited((a) => (a.data.parsed.info.tokenAmount.amount = '1.5')),
    ];
    for (const rec of faults) await expect(readSolanaBalances(F.addresses.funded, undefined, replay(rec))).rejects.toThrow(/malformed|whole-number/);
  });

  it('refuses a lamport count it can’t read exactly, and an answer of the wrong length', async () => {
    const big = edited((_, w) => (w.lamports = 2 ** 60));
    await expect(readSolanaBalances(F.addresses.funded, undefined, replay(big))).rejects.toThrow(/malformed/);
    const short = structuredClone(F.funded);
    (short.response as { result: { value: unknown[] } }).result.value.pop();
    await expect(readSolanaBalances(F.addresses.funded, undefined, replay(short))).rejects.toThrow(/malformed/);
  });

  it('takes only null as “no account”: any other non-object for the wallet or the token account is refused', async () => {
    for (const index of [0, 1])
      for (const bad of [undefined, false, 0, '', 'account', [], [null]]) {
        const rec = structuredClone(F.funded);
        (rec.response as { result: { value: unknown[] } }).result.value[index] = bad;
        await expect(readSolanaBalances(F.addresses.funded, undefined, replay(rec)), `value[${index}] = ${JSON.stringify(bad)}`).rejects.toThrow(/malformed/);
      }
  });

  it('says the HTTP status when a node answers without JSON-RPC (a 429 with an error page)', async () => {
    const post: JsonPost = async () => ({ status: 429, json: {} });
    await expect(readSolanaBalances(F.addresses.funded, undefined, post)).rejects.toThrow('Solana node answered 429');
  });
});

describe('Solana links and config', () => {
  it('links to Solscan', () => {
    expect(accountUrl('solana', F.addresses.funded)).toBe(`https://solscan.io/account/${F.addresses.funded}`);
    expect(txUrl('solana', 'sig')).toBe('https://solscan.io/tx/sig');
    expect(EXPLORER_NAMES.solana).toBe('Solscan');
  });

  it('reads PublicNode by default', () => {
    expect(SOLANA_MAINNET.rpcUrl).toBe('https://solana-rpc.publicnode.com');
  });
});
