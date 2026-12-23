import type { HanaAddresses, UnconfirmedAddresses } from '@hana-id/web';
import { useEffect, useState } from 'react';
import { formatAmount, shortAccount, shortHex } from '../sodax/format';
import { CHAIN_NAMES, tokensOn, type DemoChain } from '../sodax/tokens';
import { readArbitrumBalances, readBaseBalances, readSonicBalances } from './base';
import { readStellarAccount } from './stellar';

// The user's wallet on the Connect page. A returning user sees it while the sign-in still runs: Journear sends the
// addresses early, marked "not yet confirmed" (`unconfirmedAddresses: 'read-only'` in src/hana/config.ts, and switched
// on for the app at Journear). Until the sign-in ends they are only for reading: the page shows their short form, says
// the wallet is still loading, offers nothing to copy or select, and uses the full address for balance reads alone.

export interface Peek {
  confirmed: boolean;
  /** `read` is the full address, for balance reads only; `display` is what the page shows. */
  evm?: { display: string; read: string };
  stellar?: { display: string; read: string };
}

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
    stellar: { display: shortAccount(addresses.stellar), read: addresses.stellar },
  };
}

type Amounts = Map<string, bigint>;

/** Token id → amount on each chain, each chain as soon as it answers; 'error' when it didn't. */
function useAmounts(evm: string | undefined, stellar: string | undefined): Partial<Record<DemoChain, Amounts | 'error'>> {
  const [seen, setSeen] = useState<{ of: string; amounts: Partial<Record<DemoChain, Amounts | 'error'>> }>({ of: '', amounts: {} });
  const of = `${evm ?? ''}|${stellar ?? ''}`;
  useEffect(() => {
    let live = true;
    const load = (chain: DemoChain, read: Promise<Amounts>) =>
      void read
        .catch((): 'error' => 'error')
        .then((v) => live && setSeen((s) => ({ of, amounts: { ...(s.of === of ? s.amounts : {}), [chain]: v } })));
    if (evm) {
      load('base', readBaseBalances(evm).then((b) => b.amounts));
      load('arbitrum', readArbitrumBalances(evm).then((b) => b.amounts));
      load('sonic', readSonicBalances(evm).then((b) => b.amounts));
    }
    if (stellar) load('stellar', readStellarAccount(stellar).then((a) => new Map([...a.balances].map(([id, b]) => [id, b.amount]))));
    return () => {
      live = false;
    };
  }, [of, evm, stellar]);
  // Never another wallet's amounts, not even for the one render before the effect runs.
  return seen.of === of ? seen.amounts : {};
}

export function WalletPeek({ peek }: { peek: Peek }) {
  const amounts = useAmounts(peek.evm?.read, peek.stellar?.read);
  const chains: DemoChain[] = [...(peek.evm ? (['base', 'arbitrum', 'sonic'] as const) : []), ...(peek.stellar ? (['stellar'] as const) : [])];
  const held = chains.flatMap((chain) => {
    const a = amounts[chain];
    if (!a || a === 'error') return [];
    return tokensOn(chain)
      .filter((t) => (a.get(t.id) ?? 0n) > 0n)
      .map((t) => ({ id: t.id, text: `${formatAmount(a.get(t.id)!, t.decimals)} ${t.symbol}`, chain: CHAIN_NAMES[chain] }));
  });
  const waiting = chains.some((c) => amounts[c] === undefined);
  const failed = chains.some((c) => amounts[c] === 'error');
  return (
    <section className="wallet-peek" data-confirmed={peek.confirmed} aria-label="Your wallet">
      <p className="wallet-peek-head">
        <strong>Your wallet</strong>
        {peek.confirmed ? null : <span className="muted small">Still loading</span>}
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
        <dt>Balance</dt>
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
