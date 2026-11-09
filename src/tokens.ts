// The tokens this sample shows and swaps: each chain's gas token plus Circle's two stablecoins, all of which Sodax lists
// as swap tokens on both Base and Stellar (sodax.config.getSupportedSwapTokensByChainId). Every address and issuer was
// checked against Circle's published list, the issuer's stellar.toml and the chain itself (README "Tokens"), and
// `checkAgainstSodax` compares them with the config packaged in @sodax/sdk when the swap page loads.
//
// Pure data and helpers, no SDK import: the Wallet page shows balances without loading the Sodax SDK.

export type DemoChain = 'base' | 'stellar';

export type TokenKind = 'evm-native' | 'erc20' | 'stellar-native' | 'stellar-asset';

export interface DemoToken {
  /** `${chain}:${symbol}`, unique in DEMO_TOKENS. */
  id: string;
  chain: DemoChain;
  symbol: string;
  name: string;
  /** The decimals balances and Sodax amounts use: ERC-20 decimals on Base, 7 (stroops) for every Stellar asset. */
  decimals: number;
  kind: TokenKind;
  /** ERC-20 contract on Base. */
  contract?: `0x${string}`;
  /** Stellar classic asset: code and issuer (a USDC balance needs a trustline to this issuer). */
  assetCode?: string;
  issuer?: string;
  /** The address Sodax uses for the token: 0x0 for ETH, the Stellar Asset Contract (C…) for Stellar assets. */
  sodaxAddress: string;
  /** The symbol in Sodax's USD oracle (sodax.backendApi.getOracleCandles). */
  priceSymbol: string;
  /** Where the address was verified. */
  source: string;
}

const CIRCLE_USDC = 'https://developers.circle.com/stablecoins/usdc-contract-addresses';
const CIRCLE_EURC = 'https://developers.circle.com/stablecoins/eurc-contract-addresses';

export const DEMO_TOKENS: readonly DemoToken[] = [
  {
    id: 'base:ETH',
    chain: 'base',
    symbol: 'ETH',
    name: 'Ether',
    decimals: 18,
    kind: 'evm-native',
    sodaxAddress: '0x0000000000000000000000000000000000000000',
    priceSymbol: 'ETH',
    source: 'Base’s native gas token',
  },
  {
    id: 'base:USDC',
    chain: 'base',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 6,
    kind: 'erc20',
    contract: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    sodaxAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
  {
    id: 'base:EURC',
    chain: 'base',
    symbol: 'EURC',
    name: 'Euro Coin (Circle)',
    decimals: 6,
    kind: 'erc20',
    contract: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
    sodaxAddress: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
    priceSymbol: 'EURC',
    source: CIRCLE_EURC,
  },
  {
    id: 'stellar:XLM',
    chain: 'stellar',
    symbol: 'XLM',
    name: 'Stellar Lumens',
    decimals: 7,
    kind: 'stellar-native',
    // The native asset's Stellar Asset Contract on pubnet.
    sodaxAddress: 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA',
    priceSymbol: 'XLM',
    source: 'Stellar’s native gas token',
  },
  {
    id: 'stellar:USDC',
    chain: 'stellar',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 7,
    kind: 'stellar-asset',
    assetCode: 'USDC',
    issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
    sodaxAddress: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
  {
    id: 'stellar:EURC',
    chain: 'stellar',
    symbol: 'EURC',
    name: 'Euro Coin (Circle)',
    decimals: 7,
    kind: 'stellar-asset',
    assetCode: 'EURC',
    issuer: 'GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2',
    sodaxAddress: 'CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV',
    priceSymbol: 'EURC',
    source: CIRCLE_EURC,
  },
];

export const CHAIN_NAMES: Record<DemoChain, string> = { base: 'Base', stellar: 'Stellar' };

export const tokensOn = (chain: DemoChain): DemoToken[] => DEMO_TOKENS.filter((t) => t.chain === chain);

export function tokenById(id: string): DemoToken {
  const t = DEMO_TOKENS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown token ${id}`);
  return t;
}

/** The gas token of a chain (kept back by the "max" helper so the swap can pay its fee). */
export const gasToken = (chain: DemoChain): DemoToken => tokensOn(chain).find((t) => t.kind === 'evm-native' || t.kind === 'stellar-native')!;

export const otherChain = (chain: DemoChain): DemoChain => (chain === 'base' ? 'stellar' : 'base');

/**
 * Whether Sodax's stablecoin bridge can carry this pair: USDC on one chain to USDC on the other. Bridgeable tokens share
 * a vault on Sodax's hub; EURC has a separate vault per chain, and ETH / XLM have no counterpart in this demo's list, so
 * those pairs are swap-only. Pure, so the page can decide before loading anything.
 */
export function isBridgePair(from: DemoToken, to: DemoToken): boolean {
  return from.symbol === 'USDC' && to.symbol === 'USDC' && from.chain !== to.chain;
}

/** What Sodax's config says about one token: `sodax.config.findSupportedTokenBySymbol(chainKey, symbol)`. */
export interface SodaxTokenInfo {
  address: string;
  decimals: number;
}

/**
 * Compares DEMO_TOKENS with the token list packaged in @sodax/sdk. Returns one line per problem (empty: all good). A token that
 * disagrees isn't offered for swaps: swapping a token Sodax doesn't route, or at the wrong decimals, would fail or
 * move the wrong amount.
 */
export function checkAgainstSodax(lookup: (token: DemoToken) => SodaxTokenInfo | undefined, tokens: readonly DemoToken[] = DEMO_TOKENS): Map<string, string> {
  const problems = new Map<string, string>();
  for (const t of tokens) {
    const s = lookup(t);
    if (!s) problems.set(t.id, `Sodax doesn’t list ${t.symbol} on ${CHAIN_NAMES[t.chain]} for swaps`);
    else if (s.address.toLowerCase() !== t.sodaxAddress.toLowerCase())
      problems.set(t.id, `Sodax’s ${t.symbol} on ${CHAIN_NAMES[t.chain]} is ${s.address}, not ${t.sodaxAddress}`);
    else if (s.decimals !== t.decimals) problems.set(t.id, `Sodax uses ${s.decimals} decimals for ${t.symbol}, not ${t.decimals}`);
  }
  return problems;
}
