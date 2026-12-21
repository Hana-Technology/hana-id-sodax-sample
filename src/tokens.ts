// The tokens this sample knows: each chain's gas token plus Circle's stablecoins, all of which Sodax lists as swap
// tokens (sodax.config.getSupportedSwapTokensByChainId). Base and Stellar have USDC and EURC; Solana and Sui have USDC
// only (Circle has no EURC there that Sodax lists, and Journear's mainnet demo lists none: MAINNET_DEMO). Every address,
// issuer, mint and coin type was checked against Circle's published list, the issuer's stellar.toml, the chain itself,
// @sodax/sdk 2.4.0's packaged config and Journear's MAINNET_DEMO (README "Tokens"), and `checkAgainstSodax` compares
// them with the config packaged in @sodax/sdk when the swap page loads.
//
// Arbitrum (42161) has ETH and Circle's USDC (no EURC: Circle has none there that Journear's demo lists), as Journear's
// MAINNET_DEMO and its known-token list name them, and @sodax/sdk 2.4.0's packaged config lists them.
//
// USDT on Base and Arbitrum is bridge-only (`bridgeOnly`): Journear's demo moves it through Sodax's USDT vault and never
// swaps it, so no swap row pays or receives it. Its addresses are the ones on Journear's token list (awaiting the Tech
// Lead today) and in @sodax/sdk 2.4.0's packaged config.
//
// Sonic (146, Sodax's hub) lists S, wS, USDC, USDT and WETH (S6): addresses and decimals as @sodax/sdk 2.4.0's packaged
// config and Journear's MAINNET_DEMO list them, read from the chain by the S6 plan (section 2.6). wS is priced as S and
// WETH as ETH, as Journear's demo prices them.
//
// The page shows only PAGE_CHAINS (Base, Arbitrum, Stellar and Sonic) until the Tech Lead says which Solana and Sui routes to
// offer (M7 question 3); the Solana and Sui tokens are here for the route table and the balance readers.
//
// Pure data and helpers, no SDK import: the Wallet page shows balances without loading the Sodax SDK.

export type DemoChain = 'base' | 'arbitrum' | 'stellar' | 'solana' | 'sui' | 'sonic';

/** Every chain, in the order the page lists them. */
export const DEMO_CHAINS: readonly DemoChain[] = ['base', 'arbitrum', 'stellar', 'sonic', 'solana', 'sui'];

/**
 * The chains the page shows today: balances, the swap pickers and the token table. Solana and Sui join when the
 * Tech Lead answers which routes to offer (M7 question 3) and the SDK preview is in (P3, P4).
 */
export const PAGE_CHAINS: readonly DemoChain[] = ['base', 'arbitrum', 'stellar', 'sonic'];

/** The EVM chains: the user has one address (their EVM address) on all of them. */
export const EVM_CHAINS: readonly DemoChain[] = ['base', 'arbitrum', 'sonic'];
export const isEvmChain = (chain: DemoChain): boolean => EVM_CHAINS.includes(chain);

export type TokenKind = 'evm-native' | 'erc20' | 'stellar-native' | 'stellar-asset' | 'solana-native' | 'solana-token' | 'sui-native' | 'sui-coin';

export interface DemoToken {
  /** `${chain}:${symbol}`, unique in DEMO_TOKENS. */
  id: string;
  chain: DemoChain;
  symbol: string;
  name: string;
  /**
   * The decimals balances and Sodax amounts use: ERC-20 decimals on Base, Arbitrum and Sonic, 7 (stroops) for every Stellar asset, the
   * mint's on Solana (9 for SOL: lamports), the coin's on Sui (9 for SUI: MIST).
   */
  decimals: number;
  kind: TokenKind;
  /** ERC-20 contract on Base, Arbitrum or Sonic. */
  contract?: `0x${string}`;
  /**
   * Moved only by Sodax's bridge in Journear's demo, never swapped: Base's and Arbitrum's USDT (Journear's
   * MAINNET_DEMO_SPOKE_USDT). No swap row pays or receives it (src/swap/routes.ts).
   */
  bridgeOnly?: true;
  /** Stellar classic asset: code and issuer (a USDC balance needs a trustline to this issuer). */
  assetCode?: string;
  issuer?: string;
  /** SPL token mint on Solana. */
  mint?: string;
  /** Coin type on Sui (`package::module::NAME`). */
  coinType?: string;
  /**
   * The address Sodax uses for the token: 0x0 for ETH (Base and Arbitrum) and S, the Stellar Asset Contract (C…) for Stellar assets, the System
   * Program for SOL, the mint for a Solana token, the coin type for Sui coins (SUI in its long form).
   */
  sodaxAddress: string;
  /** The symbol in Sodax's USD oracle (sodax.backendApi.getOracleCandles). */
  priceSymbol: string;
  /** Where the address was verified. */
  source: string;
}

const CIRCLE_USDC = 'https://developers.circle.com/stablecoins/usdc-contract-addresses';
const CIRCLE_EURC = 'https://developers.circle.com/stablecoins/eurc-contract-addresses';
/** Sonic's wS, USDT and WETH: no issuer list like Circle's, so the source is Sodax's packaged config and the chain. */
const SODAX_SONIC = '@sodax/sdk 2.4.0 Sonic swap tokens; name() and decimals() read on Sonic (S6 plan 2.6)';
/** Base's and Arbitrum's USDT: Journear's token list (awaiting the Tech Lead) and @sodax/sdk 2.4.0's packaged config. */
const SPOKE_USDT = 'Journear’s token list (KNOWN_TOKENS_AWAITING_TECH_LEAD) and @sodax/sdk 2.4.0’s packaged config';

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
    id: 'base:USDT',
    chain: 'base',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    kind: 'erc20',
    contract: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
    sodaxAddress: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2',
    priceSymbol: 'USDT',
    bridgeOnly: true,
    source: SPOKE_USDT,
  },
  {
    id: 'arbitrum:ETH',
    chain: 'arbitrum',
    symbol: 'ETH',
    name: 'Ether',
    decimals: 18,
    kind: 'evm-native',
    sodaxAddress: '0x0000000000000000000000000000000000000000',
    priceSymbol: 'ETH',
    source: 'Arbitrum’s native gas token',
  },
  {
    id: 'arbitrum:USDC',
    chain: 'arbitrum',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 6,
    kind: 'erc20',
    contract: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    sodaxAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
  {
    id: 'arbitrum:USDT',
    chain: 'arbitrum',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    kind: 'erc20',
    contract: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
    sodaxAddress: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9',
    priceSymbol: 'USDT',
    bridgeOnly: true,
    source: SPOKE_USDT,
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
  {
    id: 'sonic:S',
    chain: 'sonic',
    symbol: 'S',
    name: 'Sonic',
    decimals: 18,
    kind: 'evm-native',
    sodaxAddress: '0x0000000000000000000000000000000000000000',
    priceSymbol: 'S',
    source: 'Sonic’s native gas token',
  },
  {
    id: 'sonic:wS',
    chain: 'sonic',
    symbol: 'wS',
    name: 'Wrapped Sonic',
    decimals: 18,
    kind: 'erc20',
    contract: '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
    sodaxAddress: '0x039e2fB66102314Ce7b64Ce5Ce3E5183bc94aD38',
    priceSymbol: 'S',
    source: SODAX_SONIC,
  },
  {
    id: 'sonic:USDC',
    chain: 'sonic',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 6,
    kind: 'erc20',
    contract: '0x29219dd400f2Bf60E5a23d13Be72B486D4038894',
    sodaxAddress: '0x29219dd400f2Bf60E5a23d13Be72B486D4038894',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
  {
    id: 'sonic:USDT',
    chain: 'sonic',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 6,
    kind: 'erc20',
    contract: '0x6047828dc181963ba44974801FF68e538dA5eaF9',
    sodaxAddress: '0x6047828dc181963ba44974801FF68e538dA5eaF9',
    priceSymbol: 'USDT',
    source: SODAX_SONIC,
  },
  {
    id: 'sonic:WETH',
    chain: 'sonic',
    symbol: 'WETH',
    name: 'Wrapped Ether on Sonic',
    decimals: 18,
    kind: 'erc20',
    contract: '0x50c42dEAcD8Fc9773493ED674b675bE577f2634b',
    sodaxAddress: '0x50c42dEAcD8Fc9773493ED674b675bE577f2634b',
    priceSymbol: 'ETH',
    source: SODAX_SONIC,
  },
  {
    id: 'solana:SOL',
    chain: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    decimals: 9,
    kind: 'solana-native',
    // Sodax names native SOL by the System Program's address.
    sodaxAddress: '11111111111111111111111111111111',
    priceSymbol: 'SOL',
    source: 'Solana’s native gas token',
  },
  {
    id: 'solana:USDC',
    chain: 'solana',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 6,
    kind: 'solana-token',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    sodaxAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
  {
    id: 'sui:SUI',
    chain: 'sui',
    symbol: 'SUI',
    name: 'Sui',
    decimals: 9,
    kind: 'sui-native',
    coinType: '0x2::sui::SUI',
    sodaxAddress: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI',
    priceSymbol: 'SUI',
    source: 'Sui’s native gas token',
  },
  {
    id: 'sui:USDC',
    chain: 'sui',
    symbol: 'USDC',
    name: 'USD Coin (Circle)',
    decimals: 6,
    kind: 'sui-coin',
    coinType: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    sodaxAddress: '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC',
    priceSymbol: 'USDC',
    source: CIRCLE_USDC,
  },
];

/** The tokens of PAGE_CHAINS: what the page shows today. */
export const PAGE_TOKENS: readonly DemoToken[] = DEMO_TOKENS.filter((t) => PAGE_CHAINS.includes(t.chain));

export const CHAIN_NAMES: Record<DemoChain, string> = { base: 'Base', arbitrum: 'Arbitrum', stellar: 'Stellar', solana: 'Solana', sui: 'Sui', sonic: 'Sonic' };

export const tokensOn = (chain: DemoChain): DemoToken[] => DEMO_TOKENS.filter((t) => t.chain === chain);

export function tokenById(id: string): DemoToken {
  const t = DEMO_TOKENS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown token ${id}`);
  return t;
}

const NATIVE_KINDS: readonly TokenKind[] = ['evm-native', 'stellar-native', 'solana-native', 'sui-native'];

/** Whether `t` is its chain's gas token. */
export const isGasToken = (t: DemoToken): boolean => NATIVE_KINDS.includes(t.kind);

/** The gas token of a chain (kept back by the "max" helper so the swap can pay its fee). */
export const gasToken = (chain: DemoChain): DemoToken => tokensOn(chain).find(isGasToken)!;

/**
 * The symbols Sodax's stablecoin bridge carries in this demo, each 1:1 into the same symbol on another chain. Bridgeable
 * tokens share a vault on Sodax's hub: USDC the sodaUSDC vault (Base's, Arbitrum's, Stellar's and Sonic's USDC), USDT
 * the sodaUSDT vault (Base's, Arbitrum's and Sonic's USDT; D1214). EURC has a separate vault per chain, and the gas
 * tokens have no counterpart in this demo's list, so those pairs are swap-only.
 *
 * Which bridges the page offers is the route table's (src/swap/routes.ts): the USDT rows only once Journear lists USDT
 * (src/hana/mainnetDemo.ts `usdtBridgeOpen`).
 */
export const BRIDGE_SYMBOLS: readonly string[] = ['USDC', 'USDT'];

/**
 * Whether Sodax's stablecoin bridge can carry this pair: one of BRIDGE_SYMBOLS on one chain to the same symbol on
 * another. Pure, so the page can decide before loading anything. Whether the demo offers the bridge for the two chains
 * is the route table's (src/swap/routes.ts `canBridge`).
 */
export function isBridgePair(from: DemoToken, to: DemoToken): boolean {
  return BRIDGE_SYMBOLS.includes(from.symbol) && from.symbol === to.symbol && from.chain !== to.chain;
}

/** What Sodax's config says about one token: `sodax.config.findSupportedTokenBySymbol(chainKey, symbol)`. */
export interface SodaxTokenInfo {
  address: string;
  decimals: number;
}

/**
 * Whether Sodax's `address` is the token's: case-insensitive on Base, Arbitrum and Sonic (EVM checksums are only a case convention),
 * exact everywhere else (base58 on Solana and Stellar's strkeys are case-sensitive; Sui coin types are compared as
 * Sodax writes them).
 */
function sameAddress(t: DemoToken, address: string): boolean {
  return isEvmChain(t.chain) ? address.toLowerCase() === t.sodaxAddress.toLowerCase() : address === t.sodaxAddress;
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
    else if (!sameAddress(t, s.address))
      problems.set(t.id, `Sodax’s ${t.symbol} on ${CHAIN_NAMES[t.chain]} is ${s.address}, not ${t.sodaxAddress}`);
    else if (s.decimals !== t.decimals) problems.set(t.id, `Sodax uses ${s.decimals} decimals for ${t.symbol}, not ${t.decimals}`);
  }
  return problems;
}
