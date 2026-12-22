// Balances on Sui mainnet: SUI and Circle's USDC, by coin type. Read-only, any address, from Mysten's public GraphQL
// service (SUI_MAINNET in config.ts).
//
// Why GraphQL: Mysten's public full nodes no longer answer JSON-RPC ("JSON-RPC on public fullnodes has been
// deprecated. Please migrate to gRPC or GraphQL endpoints"), and gRPC needs a protobuf client this page doesn't carry.
// One query asks for both coin types. `totalBalance` is the coins the address owns plus its address balance (Sui's
// balance accumulator), which is what a wallet can spend.
//
// Sui specifics a partner has to show: an address needs no setup to receive a coin type (no trustline, no token
// account), and every transaction pays its gas in SUI (GAS_RESERVE in src/sodax/limits.ts keeps some back).
import { SUI_MAINNET } from '../hana/config';
import { tokenById, tokensOn, type DemoToken } from '../sodax/tokens';
import { parseIntegerAmount } from '../sodax/format';
import { postJson, type JsonPost } from './post';

/** A Sui address: `0x` and 64 hex digits (the full form; wallets and Journear give it so). */
export const isSuiAddress = (text: string): boolean => /^0x[0-9a-fA-F]{64}$/.test(text);

/**
 * The query, one aliased `balance` per coin type. Pinned by test/fixtures/sui-graphql.json, recorded with exactly this
 * text, so a change here needs a new recording.
 */
export const SUI_BALANCES_QUERY =
  'query Balances($owner: SuiAddress!, $usdc: String!) { address(address: $owner) { address sui: balance(coinType: "0x2::sui::SUI") { coinType { repr } totalBalance } usdc: balance(coinType: $usdc) { coinType { repr } totalBalance } } }';

/** The long form of `0x2::sui::SUI`, as GraphQL names it back. */
const SUI_COIN_TYPE_LONG = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';

export interface SuiBalances {
  /** Token id → amount in smallest units (MIST for SUI). */
  amounts: Map<string, bigint>;
}

interface GraphqlBalance {
  coinType?: { repr?: unknown };
  totalBalance?: unknown;
}

interface GraphqlAnswer {
  data?: { address?: { address?: unknown; sui?: GraphqlBalance | null; usdc?: GraphqlBalance | null } | null } | null;
  errors?: { message?: string }[];
}

const malformed = () => new Error('Sui GraphQL sent a malformed balance answer');

/** The alias each demo token is asked under. */
const aliasOf = (t: DemoToken): 'sui' | 'usdc' => {
  if (t.kind === 'sui-native') return 'sui';
  if (t.kind === 'sui-coin' && t.symbol === 'USDC') return 'usdc';
  throw new Error(`${t.id} is not a Sui token this page reads`);
};

/**
 * SUI and USDC for `address` from Sui's GraphQL service (`post`; the page's default is Mysten's). Throws for a
 * malformed address, a GraphQL error or an answer of the wrong shape, and when the service names back another coin
 * type; a coin type the address never held is 0.
 */
export async function readSuiBalances(address: string, tokens: DemoToken[] = tokensOn('sui'), post: JsonPost = postJson(SUI_MAINNET.graphqlUrl, 'Sui GraphQL')): Promise<SuiBalances> {
  if (!isSuiAddress(address)) throw new Error('Not a Sui address');
  for (const t of tokens) aliasOf(t);
  // The query always asks for both coin types; only those of `tokens` are read from the answer.
  const { status, json } = await post({ query: SUI_BALANCES_QUERY, variables: { owner: address.toLowerCase(), usdc: tokenById('sui:USDC').coinType } });
  const answer = (json ?? {}) as GraphqlAnswer;
  if (answer.errors?.length) throw new Error(`Sui GraphQL refused the balance query: ${answer.errors[0]?.message ?? 'no message'}`);
  if (status !== 200) throw new Error(`Sui GraphQL answered ${status}`);
  const a = answer.data?.address;
  if (!a) throw malformed();
  // The service names back the address it read: it must be the one asked about.
  if (typeof a.address !== 'string' || a.address.toLowerCase() !== address.toLowerCase()) throw new Error(`Sui GraphQL answered for ${String(a.address)}, not ${address.toLowerCase()}`);
  const amounts = new Map<string, bigint>();
  for (const t of tokens) {
    const alias = aliasOf(t);
    const b = a[alias];
    if (!b || typeof b.totalBalance !== 'string') throw malformed();
    const expected = alias === 'sui' ? SUI_COIN_TYPE_LONG : t.coinType;
    if (b.coinType?.repr !== expected) throw new Error(`Sui GraphQL answered for ${String(b.coinType?.repr)}, not ${expected}`);
    amounts.set(t.id, parseIntegerAmount(b.totalBalance));
  }
  return { amounts };
}
