// Balances on Stellar mainnet from Horizon: XLM, and each classic asset with its trustline. Read-only, any address.
//
// Stellar specifics a partner has to show:
// - An account doesn't exist until it holds at least the minimum balance (2 × the base reserve, 1 XLM today);
//   Horizon answers 404 until then.
// - Holding USDC needs a trustline to Circle's issuer first (a change_trust operation), and each trustline locks
//   another 0.5 XLM of reserve.
// - Only an asset with the right issuer counts: anyone can issue an asset called "USDC".
import { STELLAR_PUBNET } from '../hana/config';
import { tokensOn, type DemoToken } from '../sodax/tokens';
import { parseStellarAmount } from '../sodax/format';

/** The base reserve in stroops (0.5 XLM). Validators can vote to change it; it has been 0.5 XLM since protocol 12. */
export const BASE_RESERVE_STROOPS = 5_000_000n;

export interface StellarAssetBalance {
  trustline: boolean;
  amount: bigint;
}

export interface StellarAccount {
  exists: boolean;
  /** Token id → trustline and amount (XLM always has `trustline: true`). */
  balances: Map<string, StellarAssetBalance>;
  /** XLM the account can spend: the balance minus the reserve its entries lock and its selling liabilities. */
  spendableXlm: bigint;
  /** XLM locked by the minimum balance. */
  reservedXlm: bigint;
}

interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  selling_liabilities?: string;
}

interface HorizonAccount {
  balances?: HorizonBalance[];
  subentry_count?: number;
  num_sponsoring?: number;
  num_sponsored?: number;
}

/** Turns Horizon's account JSON (or null for a 404) into the balances of `tokens`. Pure, so it is unit-tested. */
export function parseHorizonAccount(json: HorizonAccount | null, tokens: DemoToken[] = tokensOn('stellar')): StellarAccount {
  const balances = new Map<string, StellarAssetBalance>();
  if (!json) {
    for (const t of tokens) balances.set(t.id, { trustline: t.kind === 'stellar-native', amount: 0n });
    return { exists: false, balances, spendableXlm: 0n, reservedXlm: 0n };
  }
  const list = json.balances ?? [];
  const native = list.find((b) => b.asset_type === 'native');
  const xlm = native ? parseStellarAmount(native.balance) : 0n;
  const selling = native?.selling_liabilities ? parseStellarAmount(native.selling_liabilities) : 0n;
  const entries = BigInt(2 + (json.subentry_count ?? 0) + (json.num_sponsoring ?? 0) - (json.num_sponsored ?? 0));
  const reservedXlm = entries * BASE_RESERVE_STROOPS;
  const spendable = xlm - reservedXlm - selling;
  for (const t of tokens) {
    if (t.kind === 'stellar-native') {
      balances.set(t.id, { trustline: true, amount: xlm });
      continue;
    }
    const line = list.find((b) => b.asset_code === t.assetCode && b.asset_issuer === t.issuer && b.asset_type !== 'native');
    balances.set(t.id, line ? { trustline: true, amount: parseStellarAmount(line.balance) } : { trustline: false, amount: 0n });
  }
  return { exists: true, balances, spendableXlm: spendable > 0n ? spendable : 0n, reservedXlm };
}

export async function readStellarAccount(address: string, fetchImpl: typeof fetch = fetch): Promise<StellarAccount> {
  const res = await fetchImpl(`${STELLAR_PUBNET.horizonUrl}/accounts/${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return parseHorizonAccount(null);
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  return parseHorizonAccount((await res.json()) as HorizonAccount);
}
