import { describe, expect, it } from 'vitest';
import { parseHorizonAccount, readStellarAccount } from '../src/balances/stellar';

const USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

describe('parseHorizonAccount', () => {
  it('reads XLM, a trusted USDC, and a missing EURC trustline', () => {
    const a = parseHorizonAccount({
      subentry_count: 1,
      balances: [
        { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC_ISSUER, balance: '3.5000000' },
        { asset_type: 'native', balance: '10.0000000', selling_liabilities: '0.0000000' },
      ],
    });
    expect(a.exists).toBe(true);
    expect(a.balances.get('stellar:XLM')).toEqual({ trustline: true, amount: 100_000_000n });
    expect(a.balances.get('stellar:USDC')).toEqual({ trustline: true, amount: 35_000_000n });
    expect(a.balances.get('stellar:EURC')).toEqual({ trustline: false, amount: 0n });
    // (2 + 1 subentry) × 0.5 XLM locked.
    expect(a.reservedXlm).toBe(15_000_000n);
    expect(a.spendableXlm).toBe(85_000_000n);
  });

  it('ignores a "USDC" from another issuer', () => {
    const a = parseHorizonAccount({
      subentry_count: 1,
      balances: [
        { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: 'GBFAKEISSUERXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', balance: '9900000.0000000' },
        { asset_type: 'native', balance: '5.0000000' },
      ],
    });
    expect(a.balances.get('stellar:USDC')).toEqual({ trustline: false, amount: 0n });
  });

  it('counts sponsorship and selling liabilities against spendable XLM, never below 0', () => {
    const a = parseHorizonAccount({
      subentry_count: 2,
      num_sponsoring: 1,
      num_sponsored: 2,
      balances: [{ asset_type: 'native', balance: '2.0000000', selling_liabilities: '0.2000000' }],
    });
    // (2 + 2 + 1 − 2) × 0.5 = 1.5 locked, 0.2 selling: 0.3 spendable.
    expect(a.spendableXlm).toBe(3_000_000n);
    const poor = parseHorizonAccount({ subentry_count: 4, balances: [{ asset_type: 'native', balance: '1.0000000' }] });
    expect(poor.spendableXlm).toBe(0n);
  });

  it('describes an account that doesn’t exist yet', () => {
    const a = parseHorizonAccount(null);
    expect(a.exists).toBe(false);
    expect(a.spendableXlm).toBe(0n);
    expect(a.balances.get('stellar:USDC')?.trustline).toBe(false);
  });
});

describe('readStellarAccount', () => {
  it('treats 404 as "not created" and other errors as errors', async () => {
    const f404 = (async () => new Response('{}', { status: 404 })) as unknown as typeof fetch;
    expect((await readStellarAccount('GABC', f404)).exists).toBe(false);
    const f500 = (async () => new Response('{}', { status: 503 })) as unknown as typeof fetch;
    await expect(readStellarAccount('GABC', f500)).rejects.toThrow('Horizon answered 503');
  });
});
