import { useCallback, useEffect, useRef, useState } from 'react';
import { isEvmChain, PAGE_TOKENS, type DemoChain } from '../sodax/tokens';
import { readArbitrumBalances, readBaseBalances, readSonicBalances, type BaseBalances } from './base';
import { readStellarAccount, type StellarAccount } from './stellar';

export interface WalletAddresses {
  evm: string;
  stellar: string;
}

/** The user's address on a page chain: the EVM address on Base, Arbitrum and Sonic, the Stellar account on Stellar. */
export function addressOn(chain: DemoChain, a: WalletAddresses): string {
  if (chain === 'stellar') return a.stellar;
  if (isEvmChain(chain)) return a.evm;
  throw new Error(`No ${chain} address here`);
}

export type Prices = Map<string, number>;

export type Load<T> =
  | { status: 'loading'; last?: T }
  | { status: 'ok'; value: T }
  | { status: 'error'; message: string; last?: T };

export interface Snapshot {
  base?: BaseBalances;
  arbitrum?: BaseBalances;
  sonic?: BaseBalances;
  stellar?: StellarAccount;
  prices?: Prices;
}

export interface Balances {
  base: Load<BaseBalances>;
  arbitrum: Load<BaseBalances>;
  sonic: Load<BaseBalances>;
  stellar: Load<StellarAccount>;
  prices: Load<Prices>;
  /** When the last refresh finished. */
  updatedAt: Date | null;
  refreshing: boolean;
  /** Token id → how much it changed in the last refresh (only tokens that changed). */
  changes: Map<string, bigint>;
  /** Re-reads every chain and the prices; resolves with what it read. */
  refresh(): Promise<Snapshot>;
  /** The latest values, for code that polls (the swap page's "wait until the balance changes"). */
  latest(): Snapshot;
}

export const valueOf = <T,>(l: Load<T>): T | undefined => (l.status === 'ok' ? l.value : l.last);

/** A token's amount in a snapshot: undefined while unknown. */
export function amountOf(s: Snapshot, tokenId: string): bigint | undefined {
  if (tokenId.startsWith('base:')) return s.base?.amounts.get(tokenId);
  if (tokenId.startsWith('arbitrum:')) return s.arbitrum?.amounts.get(tokenId);
  if (tokenId.startsWith('sonic:')) return s.sonic?.amounts.get(tokenId);
  return s.stellar?.balances.get(tokenId)?.amount;
}

/** What `balances` knows now (the last value while a read runs), as a snapshot for amountOf. */
export const snapshotOf = (b: Pick<Balances, 'base' | 'arbitrum' | 'sonic' | 'stellar'>): Snapshot => ({
  base: valueOf(b.base),
  arbitrum: valueOf(b.arbitrum),
  sonic: valueOf(b.sonic),
  stellar: valueOf(b.stellar),
});

const PRICE_SYMBOLS = [...new Set(PAGE_TOKENS.map((t) => t.priceSymbol))];

/** A read that never answers must not leave the page on "Refreshing" for good. */
function withTimeout<T>(p: Promise<T>, ms: number, why: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error(why)), ms)))]).finally(() => clearTimeout(timer));
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Balances of the demo tokens for one EVM and one Stellar address, on Base, Arbitrum, Sonic and Stellar mainnet (the EVM
 * address on every EVM chain), with USD prices from
 * Sodax's oracle. Reads on mount and when the addresses change; `refresh()` re-reads. Read-only: any address works.
 */
export function useBalances(addresses: WalletAddresses | null): Balances {
  const [base, setBase] = useState<Load<BaseBalances>>({ status: 'loading' });
  const [arbitrum, setArbitrum] = useState<Load<BaseBalances>>({ status: 'loading' });
  const [sonic, setSonic] = useState<Load<BaseBalances>>({ status: 'loading' });
  const [stellar, setStellar] = useState<Load<StellarAccount>>({ status: 'loading' });
  const [prices, setPrices] = useState<Load<Prices>>({ status: 'loading' });
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [changes, setChanges] = useState<Map<string, bigint>>(new Map());
  const snap = useRef<Snapshot>({});
  const seq = useRef(0);
  const evm = addresses?.evm ?? null;
  const g = addresses?.stellar ?? null;

  const refresh = useCallback(async (): Promise<Snapshot> => {
    if (!evm || !g) return {};
    const id = ++seq.current;
    const current = () => id === seq.current;
    setRefreshing(true);
    setBase((l) => ({ status: 'loading', last: valueOf(l) }));
    setArbitrum((l) => ({ status: 'loading', last: valueOf(l) }));
    setSonic((l) => ({ status: 'loading', last: valueOf(l) }));
    setStellar((l) => ({ status: 'loading', last: valueOf(l) }));
    const before = snap.current;
    // Prices come from the Sodax SDK, loaded on first use so pages without a swap stay light.
    const pricesP = withTimeout(import('../sodax/prices').then((m) => m.getUsdPrices(PRICE_SYMBOLS)), 15_000, 'Sodax’s price oracle didn’t answer');
    const [b, s, p, so, ar] = await Promise.allSettled([readBaseBalances(evm), readStellarAccount(g), pricesP, readSonicBalances(evm), readArbitrumBalances(evm)]);
    if (!current()) return snap.current;
    const next: Snapshot = {
      base: b.status === 'fulfilled' ? b.value : before.base,
      arbitrum: ar.status === 'fulfilled' ? ar.value : before.arbitrum,
      sonic: so.status === 'fulfilled' ? so.value : before.sonic,
      stellar: s.status === 'fulfilled' ? s.value : before.stellar,
      prices: p.status === 'fulfilled' ? p.value : before.prices,
    };
    setBase(b.status === 'fulfilled' ? { status: 'ok', value: b.value } : { status: 'error', message: message(b.reason), last: before.base });
    setArbitrum(ar.status === 'fulfilled' ? { status: 'ok', value: ar.value } : { status: 'error', message: message(ar.reason), last: before.arbitrum });
    setSonic(so.status === 'fulfilled' ? { status: 'ok', value: so.value } : { status: 'error', message: message(so.reason), last: before.sonic });
    setStellar(s.status === 'fulfilled' ? { status: 'ok', value: s.value } : { status: 'error', message: message(s.reason), last: before.stellar });
    setPrices(p.status === 'fulfilled' ? { status: 'ok', value: p.value } : { status: 'error', message: message(p.reason), last: before.prices });
    const delta = new Map<string, bigint>();
    if (before.base || before.arbitrum || before.sonic || before.stellar) {
      for (const t of PAGE_TOKENS) {
        const was = amountOf(before, t.id);
        const now = amountOf(next, t.id);
        if (was !== undefined && now !== undefined && was !== now) delta.set(t.id, now - was);
      }
    }
    setChanges(delta);
    snap.current = next;
    setUpdatedAt(new Date());
    setRefreshing(false);
    return next;
  }, [evm, g]);

  useEffect(() => {
    snap.current = {};
    setChanges(new Map());
    setBase({ status: 'loading' });
    setArbitrum({ status: 'loading' });
    setSonic({ status: 'loading' });
    setStellar({ status: 'loading' });
    void refresh();
    return () => {
      seq.current++;
    };
  }, [refresh]);

  const latest = useCallback(() => snap.current, []);
  return { base, arbitrum, sonic, stellar, prices, updatedAt, refreshing, changes, refresh, latest };
}
