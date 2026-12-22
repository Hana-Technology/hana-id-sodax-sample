import { ChainKeys, Sodax } from '@sodax/sdk';
import { describe, expect, it } from 'vitest';
import { checkAgainstSodax, DEMO_CHAINS, DEMO_TOKENS, gasToken, isBridgePair, isGasToken, PAGE_CHAINS, PAGE_TOKENS, tokenById, tokensOn, type DemoChain } from '../src/sodax/tokens';

describe('DEMO_TOKENS', () => {
  it('has the gas token, USDC and EURC on each chain (and Base’s bridge-only USDT)', () => {
    expect(tokensOn('base').map((t) => t.symbol)).toEqual(['ETH', 'USDC', 'EURC', 'USDT']);
    expect(tokensOn('stellar').map((t) => t.symbol)).toEqual(['XLM', 'USDC', 'EURC']);
    expect(gasToken('base').symbol).toBe('ETH');
    expect(gasToken('stellar').symbol).toBe('XLM');
  });

  it('has SOL and USDC on Solana, SUI and USDC on Sui (no EURC there)', () => {
    expect(tokensOn('solana').map((t) => t.symbol)).toEqual(['SOL', 'USDC']);
    expect(tokensOn('sui').map((t) => t.symbol)).toEqual(['SUI', 'USDC']);
    expect(gasToken('solana').symbol).toBe('SOL');
    expect(gasToken('sui').symbol).toBe('SUI');
    expect(DEMO_TOKENS.filter(isGasToken).map((t) => t.id)).toEqual(['base:ETH', 'arbitrum:ETH', 'stellar:XLM', 'sonic:S', 'solana:SOL', 'sui:SUI']);
  });

  it('shows Base, Arbitrum, Stellar and Sonic on the page today', () => {
    expect(DEMO_CHAINS).toEqual(['base', 'arbitrum', 'stellar', 'sonic', 'solana', 'sui']);
    expect(PAGE_CHAINS).toEqual(['base', 'arbitrum', 'stellar', 'sonic']);
    expect(PAGE_TOKENS.map((t) => t.id)).toEqual([
      'base:ETH', 'base:USDC', 'base:EURC', 'base:USDT', 'arbitrum:ETH', 'arbitrum:USDC', 'arbitrum:USDT',
      'stellar:XLM', 'stellar:USDC', 'stellar:EURC', 'sonic:S', 'sonic:wS', 'sonic:USDC', 'sonic:USDT', 'sonic:WETH',
    ]);
  });

  // Journear's MAINNET_DEMO for 42161 and MAINNET_DEMO_SPOKE_USDT, and its known-token list (hana-id packages/core at
  // origin/next): Arbitrum's ETH and Circle's USDC; Base's and Arbitrum's USDT, bridge-only.
  it('has ETH, USDC and bridge-only USDT on Arbitrum, and bridge-only USDT on Base, at Journear’s addresses', () => {
    expect(tokensOn('arbitrum').map((t) => [t.symbol, t.sodaxAddress, t.decimals, t.priceSymbol, t.bridgeOnly ?? false])).toEqual([
      ['ETH', '0x0000000000000000000000000000000000000000', 18, 'ETH', false],
      ['USDC', '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 6, 'USDC', false],
      ['USDT', '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 6, 'USDT', true],
    ]);
    expect(tokenById('base:USDT')).toMatchObject({ contract: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6, priceSymbol: 'USDT', bridgeOnly: true });
    expect(gasToken('arbitrum').id).toBe('arbitrum:ETH');
    // Only these two are bridge-only: Sonic's USDT is swapped too.
    expect(DEMO_TOKENS.filter((t) => t.bridgeOnly).map((t) => t.id)).toEqual(['base:USDT', 'arbitrum:USDT']);
  });

  // The S6 plan (section 2.6, read from Sonic with two providers agreeing) and Journear's MAINNET_DEMO listing for 146.
  it('has S, wS, USDC, USDT and WETH on Sonic, at the addresses and decimals read from the chain', () => {
    expect(tokensOn('sonic').map((t) => [t.symbol, t.sodaxAddress, t.decimals, t.priceSymbol])).toEqual([
      ['S', '0x0000000000000000000000000000000000000000', 18, 'S'],
      ['wS', '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38', 18, 'S'],
      ['USDC', '0x29219dd400f2Bf60E5a23d13Be72B486D4038894', 6, 'USDC'],
      ['USDT', '0x6047828dc181963ba44974801FF68e538dA5eaF9', 6, 'USDT'],
      ['WETH', '0x50c42dEAcD8Fc9773493ED674b675bE577f2634b', 18, 'ETH'],
    ]);
    expect(gasToken('sonic').id).toBe('sonic:S');
  });

  it('has unique ids of the form chain:symbol', () => {
    const ids = DEMO_TOKENS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of DEMO_TOKENS) expect(t.id).toBe(`${t.chain}:${t.symbol}`);
    expect(() => tokenById('base:DOGE')).toThrow();
  });

  it('pins Circle’s addresses (docs/swaps.md "Tokens" cites the sources)', () => {
    expect(tokenById('base:USDC').contract).toBe('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
    expect(tokenById('base:EURC').contract).toBe('0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42');
    expect(tokenById('arbitrum:USDC').contract).toBe('0xaf88d065e77c8cC2239327C5EDb3A432268e5831');
    expect(tokenById('stellar:USDC').issuer).toBe('GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN');
    expect(tokenById('stellar:EURC').issuer).toBe('GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2');
    expect(tokenById('solana:USDC').mint).toBe('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
    expect(tokenById('sui:USDC').coinType).toBe('0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC');
  });

  // Journear's MAINNET_DEMO (hana-id packages/core/src/mainnet-demo.ts at origin/next b9a503e81): the Solana and Sui
  // listings by mint and coin type, with their decimals. Pinned here rather than read from the SDK.
  it('matches Journear’s MAINNET_DEMO for Solana and Sui', () => {
    const MAINNET_DEMO = {
      solana: { native: { symbol: 'SOL', decimals: 9 }, tokens: { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', decimals: 6 } } },
      sui: { native: { symbol: 'SUI', decimals: 9 }, tokens: { '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC': { symbol: 'USDC', decimals: 6 } } },
    };
    for (const chain of ['solana', 'sui'] as const) {
      const listing = MAINNET_DEMO[chain];
      expect(gasToken(chain)).toMatchObject(listing.native);
      const tokens = tokensOn(chain).filter((t) => !isGasToken(t));
      expect(Object.fromEntries(tokens.map((t) => [t.mint ?? t.coinType, { symbol: t.symbol, decimals: t.decimals }]))).toEqual(listing.tokens);
    }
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
      if (t.kind === 'solana-token') expect(t.sodaxAddress).toBe(t.mint);
      if (t.kind === 'solana-native') expect(t.sodaxAddress).toBe('11111111111111111111111111111111');
      if (t.kind === 'sui-coin') expect(t.sodaxAddress).toBe(t.coinType);
      if (t.kind === 'sui-native') expect(t.coinType).toBe('0x2::sui::SUI');
      if (t.chain === 'solana' || t.chain === 'sui') expect(t.priceSymbol).toBe(t.symbol);
    }
  });
});

describe('checkAgainstSodax', () => {
  const same = (t: (typeof DEMO_TOKENS)[number]) => ({ address: t.chain === 'base' || t.chain === 'arbitrum' || t.chain === 'sonic' ? t.sodaxAddress.toUpperCase() : t.sodaxAddress, decimals: t.decimals });

  it('reports nothing when Sodax agrees (Base addresses compared case-insensitively)', () => {
    expect(checkAgainstSodax(same).size).toBe(0);
  });

  it('compares Solana and Sui identifiers exactly (base58 and Move type names are case-sensitive)', () => {
    const problems = checkAgainstSodax((t) => ({ address: t.chain === 'solana' || t.chain === 'sui' ? t.sodaxAddress.toLowerCase() : t.sodaxAddress, decimals: t.decimals }));
    // The System Program's address has no letters, so lower case leaves it alone.
    expect([...problems.keys()].sort()).toEqual(['solana:USDC', 'sui:SUI', 'sui:USDC']);
  });

  it('agrees with the config packaged in @sodax/sdk 2.4.0, on all six networks', () => {
    const sodax = new Sodax();
    const keys: Record<DemoChain, string> = { base: ChainKeys.BASE_MAINNET, arbitrum: ChainKeys.ARBITRUM_MAINNET, stellar: ChainKeys.STELLAR_MAINNET, solana: ChainKeys.SOLANA_MAINNET, sui: ChainKeys.SUI_MAINNET, sonic: ChainKeys.SONIC_MAINNET };
    const problems = checkAgainstSodax((t) => sodax.config.findSupportedTokenBySymbol(keys[t.chain] as typeof ChainKeys.BASE_MAINNET, t.symbol));
    expect([...problems.entries()]).toEqual([]);
    // Sodax lists no EURC on Solana or Sui.
    expect(sodax.config.findSupportedTokenBySymbol(ChainKeys.SOLANA_MAINNET, 'EURC')).toBeUndefined();
    expect(sodax.config.findSupportedTokenBySymbol(ChainKeys.SUI_MAINNET, 'EURC')).toBeUndefined();
    // Nor on Arbitrum.
    expect(sodax.config.findSupportedTokenBySymbol(ChainKeys.ARBITRUM_MAINNET, 'EURC')).toBeUndefined();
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
    expect(isBridgePair(t('solana:USDC'), t('solana:USDC'))).toBe(false);
  });

  it('is true for USDT ⇄ USDT across chains (the route table offers it only once Journear lists USDT)', () => {
    expect(isBridgePair(t('base:USDT'), t('arbitrum:USDT'))).toBe(true);
    expect(isBridgePair(t('sonic:USDT'), t('base:USDT'))).toBe(true);
    expect(isBridgePair(t('base:USDT'), t('sonic:USDC'))).toBe(false);
  });

  it('is true for USDC to and from Solana and Sui (the route table decides which bridges are offered)', () => {
    expect(isBridgePair(t('base:USDC'), t('solana:USDC'))).toBe(true);
    expect(isBridgePair(t('sui:USDC'), t('stellar:USDC'))).toBe(true);
    expect(isBridgePair(t('solana:SOL'), t('sui:SUI'))).toBe(false);
  });
});
