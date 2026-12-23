import type { HanaAddresses, UnconfirmedAddresses } from '@hana-id/web';
import { CircleNotch } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatAmount, shortHex } from '../sodax/format';
import { CHAIN_NAMES, tokensOn, type DemoChain } from '../sodax/tokens';
import { readArbitrumBalances, readBaseBalances, readSonicBalances } from './base';
import { readStellarAccount } from './stellar';

// The user's wallet on the Connect page. A returning user sees it while the sign-in still runs: Journear sends the
// addresses early, marked "not yet confirmed" (`unconfirmedAddresses: 'read-only'` in src/hana/config.ts, and switched
// on for the app at Journear). Until the sign-in ends they are only for reading: the page shows their short form, says
// the wallet is still loading (a small spinner), offers nothing to copy or select, and uses the full address for balance reads alone.

export interface Peek {
  confirmed: boolean;
  /** `read` is the full address, for balance reads only; `display` is what the page shows. */
  evm?: { display: string; read: string };
  stellar?: { display: string; read: string };
}

/** The SDK's own short form of a Stellar address, so it reads the same before and after the sign-in ends. */
const shortStellar = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`;

/** What to show: the early addresses while there are any, else the signed-in ones, else nothing. */
export function peekOf(addresses: Pick<HanaAddresses, 'evm' | 'stellar'> | null, early: UnconfirmedAddresses | null): Peek | null {
  if (early) {
    if (!early.evm && !early.stellar) return null;
    return {
      confirmed: false,
      ...(early.evm ? { evm: { display: early.evm.display, read: early.evm.readOnlyAddress } } : {}),
      ...(early.stellar ? { stellar: { display: early.stellar.display, read: early.stellar.readOnlyAddress } } : {}),
    };
  }
  if (!addresses) return null;
  return {
    confirmed: true,
    evm: { display: shortHex(addresses.evm), read: addresses.evm },
    stellar: { display: shortStellar(addresses.stellar), read: addresses.stellar },
  };
}

type Amounts = Map<string, bigint>;

type Reads = Partial<Record<DemoChain, { address: string; amounts: Amounts | 'error' }>>;

/** Token id → amount on each chain, each chain as soon as it answers; 'error' when it didn't. */
function useAmounts(evm: string | undefined, stellar: string | undefined): (chain: DemoChain) => Amounts | 'error' | undefined {
  const [reads, setReads] = useState<Reads>({});
  // One effect per address: when only one of them arrived early, the other's arrival reads nothing twice.
  useEffect(() => {
    if (!evm) return;
    return readInto(setReads, evm, {
      base: readBaseBalances(evm).then((b) => b.amounts),
      arbitrum: readArbitrumBalances(evm).then((b) => b.amounts),
      sonic: readSonicBalances(evm).then((b) => b.amounts),
    });
  }, [evm]);
  useEffect(() => {
    if (!stellar) return;
    return readInto(setReads, stellar, { stellar: readStellarAccount(stellar).then((a) => new Map([...a.balances].map(([id, b]) => [id, b.amount]))) });
  }, [stellar]);
  // Never another wallet's amounts, not even for the one render before the effects run.
  return (chain) => {
    const r = reads[chain];
    return r && r.address === (chain === 'stellar' ? stellar : evm) ? r.amounts : undefined;
  };
}

/** Puts each chain's answer in place as it comes; returns the effect's clean-up, after which nothing is written. */
function readInto(set: (f: (r: Reads) => Reads) => void, address: string, from: Partial<Record<DemoChain, Promise<Amounts>>>): () => void {
  let live = true;
  for (const [chain, read] of Object.entries(from))
    void read
      .catch((): 'error' => 'error')
      .then((amounts) => {
        if (live) set((r) => ({ ...r, [chain]: { address, amounts } }));
      });
  return () => {
    live = false;
  };
}

export function WalletPeek({ peek }: { peek: Peek }) {
  const amountsOn = useAmounts(peek.evm?.read, peek.stellar?.read);
  const chains: DemoChain[] = [...(peek.evm ? (['base', 'arbitrum', 'sonic'] as const) : []), ...(peek.stellar ? (['stellar'] as const) : [])];
  const held = chains.flatMap((chain) => {
    const a = amountsOn(chain);
    if (!a || a === 'error') return [];
    return tokensOn(chain)
      .filter((t) => (a.get(t.id) ?? 0n) > 0n)
      .map((t) => ({ id: t.id, text: `${formatAmount(a.get(t.id)!, t.decimals)} ${t.symbol}`, chain: CHAIN_NAMES[chain] }));
  });
  const waiting = chains.some((c) => amountsOn(c) === undefined);
  const failed = chains.some((c) => amountsOn(c) === 'error');
  return (
    <section className="wallet-peek" data-confirmed={peek.confirmed} aria-label="Your wallet">
      <p className="wallet-peek-head">
        <strong>Your wallet</strong>
        {peek.confirmed ? null : <CircleNotch size={14} className="spin" role="img" aria-label="Still loading" />}
      </p>
      <dl className="kv">
        {peek.evm ? (
          <>
            <dt>EVM</dt>
            <dd className="mono">{peek.evm.display}</dd>
          </>
        ) : null}
        {peek.stellar ? (
          <>
            <dt>Stellar</dt>
            <dd className="mono">{peek.stellar.display}</dd>
          </>
        ) : null}
        <dt>Mainnet balance</dt>
        <dd>
          {held.map((h) => (
            <div key={h.id}>
              {h.text} <span className="muted small">{h.chain}</span>
            </div>
          ))}
          {waiting ? (
            <span className="skeleton" style={{ width: 120 }} />
          ) : failed ? (
            <span className="muted">Couldn’t load every balance.</span>
          ) : held.length === 0 ? (
            <span className="muted">Empty</span>
          ) : null}
        </dd>
      </dl>
    </section>
  );
}
