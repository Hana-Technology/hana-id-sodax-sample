import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { accountUrl, EXPLORER_NAMES, txUrl } from '../src/balances/links';
import type { JsonPost } from '../src/balances/post';
import { isSuiAddress, readSuiBalances, SUI_BALANCES_QUERY } from '../src/balances/sui';
import { SUI_MAINNET } from '../src/hana/config';
import { tokenById } from '../src/sodax/tokens';

// Answers recorded from Mysten's Sui mainnet GraphQL service (read-only; test/fixtures/sui-graphql.json says when).
interface Recorded {
  request: { query: string; variables: { owner: string; usdc: string } };
  status: number;
  response: unknown;
}
const F = JSON.parse(readFileSync(new URL('./fixtures/sui-graphql.json', import.meta.url), 'utf8')) as {
  addresses: { funded: string; empty: string };
  funded: Recorded;
  empty: Recorded;
  badAddress: Recorded;
};

function replay(rec: Recorded, seen: unknown[] = []): JsonPost {
  return async (body) => {
    seen.push(body);
    expect(body).toEqual(rec.request);
    return { status: rec.status, json: structuredClone(rec.response) };
  };
}

type Answer = { data: { address: { address: string; sui: { coinType: { repr: string }; totalBalance: string }; usdc: { coinType: { repr: string }; totalBalance: string } } } };

function edited(edit: (a: Answer['data']['address']) => void): Recorded {
  const rec = structuredClone(F.funded);
  edit((rec.response as Answer).data.address);
  return rec;
}

describe('readSuiBalances, recorded answers', () => {
  it('asks with exactly the recorded query (a changed query needs a new recording)', () => {
    expect(F.funded.request.query).toBe(SUI_BALANCES_QUERY);
    expect(F.funded.request.variables.usdc).toBe(tokenById('sui:USDC').coinType);
  });

  it('was recorded naming back the address asked about', () => {
    expect((F.funded.response as Answer).data.address.address).toBe(F.addresses.funded);
    expect((F.empty.response as Answer).data.address.address).toBe(F.addresses.empty);
  });

  it('reads SUI and USDC in one query', async () => {
    const seen: unknown[] = [];
    const b = await readSuiBalances(F.addresses.funded, undefined, replay(F.funded, seen));
    expect(seen).toHaveLength(1);
    const a = (F.funded.response as Answer).data.address;
    expect(b.amounts.get('sui:SUI')).toBe(BigInt(a.sui.totalBalance));
    expect(b.amounts.get('sui:USDC')).toBe(BigInt(a.usdc.totalBalance));
    expect(b.amounts.get('sui:USDC')! > 0n).toBe(true);
  });

  it('reads an address that never held either coin as 0', async () => {
    const b = await readSuiBalances(F.addresses.empty, undefined, replay(F.empty));
    expect(b.amounts.get('sui:SUI')).toBe(0n);
    expect(b.amounts.get('sui:USDC')).toBe(0n);
  });

  it('passes on the service’s error', async () => {
    const rec = { ...F.badAddress, request: F.funded.request };
    await expect(readSuiBalances(F.addresses.funded, undefined, replay(rec))).rejects.toThrow(/Sui GraphQL refused the balance query: Failed to parse "SuiAddress"/);
  });

  it('asks for the address in lower case, and refuses a short or bare one before any call', async () => {
    const upper = '0x' + F.addresses.funded.slice(2).toUpperCase();
    await expect(readSuiBalances(upper, undefined, replay(F.funded))).resolves.toBeTruthy();
    const seen: unknown[] = [];
    for (const bad of ['0x2', F.addresses.funded.slice(2), F.addresses.funded + '0'])
      await expect(readSuiBalances(bad, undefined, replay(F.funded, seen))).rejects.toThrow('Not a Sui address');
    expect(seen).toHaveLength(0);
  });
});

describe('readSuiBalances, built from the recorded shape', () => {
  it('reads dust exactly', async () => {
    const rec = edited((a) => {
      a.sui.totalBalance = '1';
      a.usdc.totalBalance = '1';
    });
    const b = await readSuiBalances(F.addresses.funded, undefined, replay(rec));
    expect(b.amounts.get('sui:SUI')).toBe(1n);
    expect(b.amounts.get('sui:USDC')).toBe(1n);
  });

  it('refuses an answer for another coin type, a missing balance or a non-integer amount', async () => {
    const faults = [
      edited((a) => (a.usdc.coinType.repr = '0x5d4b302506645c37ff133b98c4b50a5ae14841659738d6d733d59d0d217a93bf::coin::COIN')),
      edited((a) => (a.sui.coinType.repr = '0x2::sui::SUI')),
      edited((a) => (a.usdc = null as never)),
      edited((a) => (a.sui.totalBalance = '-1')),
    ];
    for (const rec of faults) await expect(readSuiBalances(F.addresses.funded, undefined, replay(rec))).rejects.toThrow(/answered for|malformed|whole-number/);
  });

  it('refuses an answer about another address, or one that doesn’t say which', async () => {
    const other = edited((a) => (a.address = F.addresses.empty));
    await expect(readSuiBalances(F.addresses.funded, undefined, replay(other))).rejects.toThrow(`Sui GraphQL answered for ${F.addresses.empty}, not ${F.addresses.funded}`);
    const missing = edited((a) => delete (a as Partial<typeof a>).address);
    await expect(readSuiBalances(F.addresses.funded, undefined, replay(missing))).rejects.toThrow(/answered for undefined/);
  });

  it('accepts the address named back in another case', async () => {
    const upper = edited((a) => (a.address = '0x' + a.address.slice(2).toUpperCase()));
    await expect(readSuiBalances(F.addresses.funded, undefined, replay(upper))).resolves.toBeTruthy();
  });

  it('says the HTTP status when the service answers without GraphQL', async () => {
    const post: JsonPost = async () => ({ status: 503, json: {} });
    await expect(readSuiBalances(F.addresses.funded, undefined, post)).rejects.toThrow('Sui GraphQL answered 503');
  });
});

describe('isSuiAddress', () => {
  it('takes 0x and 64 hex digits', () => {
    expect(isSuiAddress(F.addresses.funded)).toBe(true);
    expect(isSuiAddress('0x2')).toBe(false);
    expect(isSuiAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe(false);
  });
});

describe('Sui links and config', () => {
  it('links to Suiscan', () => {
    expect(accountUrl('sui', F.addresses.funded)).toBe(`https://suiscan.xyz/mainnet/account/${F.addresses.funded}`);
    expect(txUrl('sui', 'digest')).toBe('https://suiscan.xyz/mainnet/tx/digest');
    expect(EXPLORER_NAMES.sui).toBe('Suiscan');
  });

  it('reads Mysten’s GraphQL service by default', () => {
    expect(SUI_MAINNET.graphqlUrl).toBe('https://graphql.mainnet.sui.io/graphql');
  });
});
