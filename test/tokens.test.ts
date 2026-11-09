import { describe, expect, it } from 'vitest';
import { checkAgainstSodax, DEMO_TOKENS, gasToken, isBridgePair, otherChain, tokenById, tokensOn } from '../src/tokens';

describe('DEMO_TOKENS', () => {
  it('has the gas token, USDC and EURC on each chain', () => {
    expect(tokensOn('base').map((t) => t.symbol)).toEqual(['ETH', 'USDC', 'EURC']);
    expect(tokensOn('stellar').map((t) => t.symbol)).toEqual(['XLM', 'USDC', 'EURC']);
    expect(gasToken('base').symbol).toBe('ETH');
    expect(gasToken('stellar').symbol).toBe('XLM');
    expect(otherChain('base')).toBe('stellar');
  });

  it('has unique ids of the form chain:symbol', () => {
    const ids = DEMO_TOKENS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of DEMO_TOKENS) expect(t.id).toBe(`${t.chain}:${t.symbol}`);
    expect(() => tokenById('base:DOGE')).toThrow();
  });

  it('pins Circle’s addresses (README "Tokens" cites the sources)', () => {
    expect(tokenById('base:USDC').contract).toBe('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
    expect(tokenById('base:EURC').contract).toBe('0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42');
    expect(tokenById('stellar:USDC').issuer).toBe('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
    expect(tokenById('stellar:EURC').issuer).toBe('GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2');
  });

  it('is shaped consistently per kind', () => {
    for (const t of DEMO_TOKENS) {
      if (t.kind === 'erc20') expect(t.sodaxAddress).toBe(t.contract);
      if (t.kind === 'evm-native') expect(t.sodaxAddress).toBe('0x0000000000000000000000000000000000000000');
      if (t.chain === 'stellar') {
        expect(t.decimals).toBe(7);
        expect(t.sodaxAddress).toMatch(/^C[A-Z2-7]{55}$/);
      }
      if (t.kind === 'stellar-asset') {
        expect(t.assetCode).toBe(t.symbol);
        expect(t.issuer).toMatch(/^G[A-Z2-7]{55}$/);
      }
    }
  });
});

describe('checkAgainstSodax', () => {
  const same = (t: (typeof DEMO_TOKENS)[number]) => ({ address: t.sodaxAddress.toUpperCase(), decimals: t.decimals });

  it('reports nothing when Sodax agrees (addresses compared case-insensitively)', () => {
    expect(checkAgainstSodax(same).size).toBe(0);
  });

  it('reports a token Sodax doesn’t list, a different address and different decimals', () => {
    const problems = checkAgainstSodax((t) => {
      if (t.id === 'base:EURC') return undefined;
      if (t.id === 'stellar:USDC') return { address: 'CSOMETHINGELSE', decimals: 7 };
      if (t.id === 'base:USDC') return { address: t.sodaxAddress, decimals: 18 };
      return same(t);
    });
    expect([...problems.keys()].sort()).toEqual(['base:EURC', 'base:USDC', 'stellar:USDC']);
    expect(problems.get('base:EURC')).toMatch(/doesn’t list EURC on Base/);
    expect(problems.get('stellar:USDC')).toMatch(/is CSOMETHINGELSE/);
    expect(problems.get('base:USDC')).toMatch(/18 decimals/);
  });
});

describe('isBridgePair', () => {
  const t = tokenById;

  it('is true for USDC ⇄ USDC across chains', () => {
    expect(isBridgePair(t('base:USDC'), t('stellar:USDC'))).toBe(true);
    expect(isBridgePair(t('stellar:USDC'), t('base:USDC'))).toBe(true);
  });

  it('is false for EURC, which has a separate vault on each chain', () => {
    expect(isBridgePair(t('base:EURC'), t('stellar:EURC'))).toBe(false);
    expect(isBridgePair(t('stellar:EURC'), t('base:EURC'))).toBe(false);
  });

  it('is false for USDC against anything else', () => {
    expect(isBridgePair(t('base:USDC'), t('stellar:EURC'))).toBe(false);
    expect(isBridgePair(t('base:ETH'), t('stellar:USDC'))).toBe(false);
    expect(isBridgePair(t('stellar:XLM'), t('base:USDC'))).toBe(false);
  });

  it('is false on one chain', () => {
    expect(isBridgePair(t('base:USDC'), t('base:USDC'))).toBe(false);
  });
});
