import { useHana } from '@hana-id/react';
import type { StellarRawTransaction } from '@sodax/sdk';
import { ArrowClockwise, ArrowSquareOut, CheckCircle, LinkSimple } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BUSY_MESSAGE, isBusy } from '../hana/errors';
import { stellarMainnetProvider } from '../sodax/providers';
import { CHAIN_NAMES, tokensOn, type DemoChain, type DemoToken } from '../sodax/tokens';
import { CopyButton } from '../ui/CopyButton';
import { SigningError } from '../ui/MainnetNotices';
import { BusyNotice, Notice } from '../ui/Notice';
import { useAction } from '../ui/useAction';
import type { AddressMode } from './addresses';
import { formatAmount, formatUsd, shortAccount, shortHex, toNumber } from '../sodax/format';
import { accountUrl, EXPLORER_NAMES, txUrl } from './links';
import { BASE_RESERVE_STROOPS, type StellarAccount } from './stellar';
import { amountOf, snapshotOf, valueOf, type Balances, type Load, type WalletAddresses } from './useBalances';

const DISPLAY_FRACTION: Record<string, number> = { ETH: 6, XLM: 4, USDC: 2, EURC: 2, S: 4, wS: 4, USDT: 2, WETH: 6 };

/** The chains the panel shows, in order: one card each. */
const PANEL_CHAINS = ['base', 'arbitrum', 'sonic', 'stellar'] as const;

/** Total USD of every known balance, or undefined until prices and every chain are in. */
export function totalUsd(b: Pick<Balances, 'prices' | 'base' | 'arbitrum' | 'sonic' | 'stellar'>): number | undefined {
  const prices = valueOf(b.prices);
  const snap = snapshotOf(b);
  if (!prices || !snap.base || !snap.arbitrum || !snap.sonic || !snap.stellar) return undefined;
  let total = 0;
  for (const chain of PANEL_CHAINS) {
    for (const t of tokensOn(chain)) {
      const amount = amountOf(snap, t.id) ?? 0n;
      const p = prices.get(t.priceSymbol);
      if (p !== undefined) total += toNumber(amount, t.decimals) * p;
    }
  }
  return total;
}

export function BalancesPanel(props: {
  balances: Balances;
  addresses: WalletAddresses;
  mode: AddressMode;
}) {
  const { balances: b, addresses } = props;
  const total = totalUsd(b);
  return (
    <div className="balances" aria-busy={b.refreshing}>
      <div className="balances-grid">
        {PANEL_CHAINS.map((chain) => (
          <ChainCard key={chain} chain={chain} address={chain === 'stellar' ? addresses.stellar : addresses.evm} {...props} />
        ))}
      </div>
      <div className="balances-foot">
        {b.prices.status === 'error' && total === undefined ? (
          <span className="muted">Dollar values aren’t available right now.</span>
        ) : (
          <span className="balances-total">{total === undefined ? '…' : `Total ≈ ${formatUsd(total)}`}</span>
        )}
        <button type="button" className="btn btn-secondary" onClick={() => void b.refresh()} disabled={b.refreshing}>
          <ArrowClockwise size={18} aria-hidden className={b.refreshing ? 'spin' : undefined} />
          {b.refreshing ? 'Refreshing' : 'Refresh'}
        </button>
      </div>
    </div>
  );
}

function ChainCard({ chain, address, balances: b, mode }: { chain: DemoChain; address: string; balances: Balances; mode: AddressMode }) {
  const load: Load<unknown> = chain === 'base' ? b.base : chain === 'arbitrum' ? b.arbitrum : chain === 'sonic' ? b.sonic : b.stellar;
  const known = valueOf(load);
  const stellar = chain === 'stellar' ? valueOf(b.stellar) : undefined;
  const prices = valueOf(b.prices);
  const short = chain === 'stellar' ? shortAccount(address, 6) : shortHex(address, 6);

  return (
    <section className="bal-card" aria-label={`${CHAIN_NAMES[chain]} mainnet balances`}>
      <header className="bal-head">
        <div>
          <span className="bal-chain">{CHAIN_NAMES[chain]}</span> <span className="muted small">mainnet</span>
        </div>
        <div className="bal-addr">
          <span className="mono" title={address}>
            {short}
          </span>
          <CopyButton value={address} label="Copy" />
          <a href={accountUrl(chain, address)} target="_blank" rel="noreferrer" className="small">
            {EXPLORER_NAMES[chain]} <ArrowSquareOut size={12} aria-hidden />
          </a>
        </div>
      </header>

      {load.status === 'error' && isBusy(load.message) ? (
        <BusyNotice detail={`Couldn’t read ${CHAIN_NAMES[chain]} balances${known ? ' (showing the last ones)' : ''}: ${load.message}`} />
      ) : load.status === 'error' ? (
        <Notice tone="error">
          <p>
            Couldn’t read {CHAIN_NAMES[chain]} balances{known ? ' (showing the last ones)' : ''}: {load.message}
          </p>
        </Notice>
      ) : null}

      {!known ? (
        <div className="bal-rows" aria-label="Loading balances">
          {tokensOn(chain).map((t) => (
            <div className="bal-row" key={t.id}>
              <span className="bal-sym">{t.symbol}</span>
              <span className="skeleton" style={{ width: 80 }} />
              <span className="skeleton" style={{ width: 48 }} />
            </div>
          ))}
        </div>
      ) : stellar && !stellar.exists ? (
        <div className="bal-empty">
          <p>
            <strong>Not on Stellar yet.</strong> Send it about 5 XLM to start.
          </p>
        </div>
      ) : (
        <div className="bal-rows">
          {tokensOn(chain).map((t) => (
            <TokenRow
              key={t.id}
              token={t}
              amount={amountOf(snapshotOf(b), t.id) ?? 0n}
              price={prices?.get(t.priceSymbol)}
              change={b.changes.get(t.id)}
              trustline={stellar?.balances.get(t.id)?.trustline}
              stellar={stellar}
              address={address}
              mode={mode}
              onChanged={() => void b.refresh()}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TokenRow(props: {
  token: DemoToken;
  amount: bigint;
  price: number | undefined;
  change: bigint | undefined;
  trustline: boolean | undefined;
  stellar: StellarAccount | undefined;
  address: string;
  mode: AddressMode;
  onChanged(): void;
}) {
  const { token: t, amount, price, change, trustline } = props;
  const usd = price === undefined ? undefined : toNumber(amount, t.decimals) * price;
  const frac = DISPLAY_FRACTION[t.symbol] ?? 4;
  const needsTrustline = t.kind === 'stellar-asset' && trustline === false;
  return (
    <div className="bal-row" data-changed={change !== undefined || undefined}>
      <span className="bal-sym" title={t.name}>
        {t.symbol}
      </span>
      <span className="bal-amt">
        {needsTrustline ? <span className="muted">–</span> : formatAmount(amount, t.decimals, frac)}
        {change !== undefined ? (
          <span className="delta" data-sign={change > 0n ? 'up' : 'down'}>
            {change > 0n ? '+' : ''}
            {formatAmount(change, t.decimals, frac)}
          </span>
        ) : null}
      </span>
      <span className="bal-usd">{needsTrustline ? '' : usd === undefined ? '' : `≈ ${formatUsd(usd)}`}</span>
      {t.kind === 'stellar-asset' ? (
        <div className="bal-extra">
          {trustline ? (
            <span className="chip" data-tone="good">
              <CheckCircle size={13} weight="fill" aria-hidden /> Trustline
            </span>
          ) : (
            <TrustlineAction {...props} />
          )}
        </div>
      ) : null}
    </div>
  );
}

/** "No trustline" and, for the signed-in user, "Add USDC trustline": a change_trust signed by the Hana Stellar wallet. */
export function TrustlineAction({ token, stellar, address, mode, onChanged }: { token: DemoToken; stellar: StellarAccount | undefined; address: string; mode: AddressMode; onChanged(): void }) {
  const { client } = useHana();
  const provider = useMemo(() => (client ? stellarMainnetProvider(client) : null), [client]);
  const [tx, setTx] = useState<StellarRawTransaction | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const send = useAction<{ hash: string; ok: boolean }>();
  const canAfford = (stellar?.spendableXlm ?? 0n) >= BASE_RESERVE_STROOPS;
  const canSign = mode === 'hana' && !!stellar?.exists && canAfford && !!provider;

  // Build the change_trust before the click: the click must hand it to Hana at once.
  useEffect(() => {
    if (!canSign) return;
    let live = true;
    setTx(null);
    setBuildError(null);
    import('../sodax/trustline')
      .then((m) => m.buildTrustline(address, token))
      .then(
        (t) => live && setTx(t),
        (e: unknown) => live && setBuildError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      live = false;
    };
  }, [canSign, address, token, stellar?.spendableXlm]);

  const sent = send.state.status === 'done' ? send.state.value : null;
  // Re-read once per confirmed transaction, and twice more shortly after, in case Horizon is a moment behind. The row
  // goes away when the trustline shows, which cancels the rest. `onChanged` is a new function on every render: as a
  // dependency it would re-read forever, each read cancelling the one before.
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const confirmed = sent?.ok ? sent.hash : null;
  useEffect(() => {
    if (!confirmed) return;
    onChangedRef.current();
    const timers = [3_000, 8_000].map((ms) => setTimeout(() => onChangedRef.current(), ms));
    return () => timers.forEach(clearTimeout);
  }, [confirmed]);

  return (
    <span className="trust">
      <span className="chip" data-tone="warn">
        {sent?.ok ? 'Confirming trustline…' : 'No trustline'}
      </span>
      {mode === 'hana' && stellar?.exists && !canAfford ? <span className="muted small">needs 0.5 XLM spendable to add one</span> : null}
      {canSign && !sent?.ok ? (
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={!tx || send.running}
          onClick={() => {
            if (!tx || !provider) return;
            // In the click, before any await: Hana's approval window opens now.
            send.run(provider.signAndSendTransaction(tx).then(async (hash) => ({ hash, ok: (await provider.waitForTransactionReceipt(hash)).successful === true })));
          }}
        >
          <LinkSimple size={15} aria-hidden />
          {send.running ? 'Waiting for Journear' : tx ? `Add ${token.symbol} trustline` : 'Preparing…'}
        </button>
      ) : null}
      {buildError ? <span className="muted small">{isBusy(buildError) ? `${BUSY_MESSAGE} (${buildError})` : `Couldn’t prepare it: ${buildError}`}</span> : null}
      {sent ? (
        <a href={txUrl('stellar', sent.hash)} target="_blank" rel="noreferrer" className="small mono">
          {sent.ok ? 'Added' : 'Failed'} {shortHex(sent.hash, 6)} <ArrowSquareOut size={12} aria-hidden />
        </a>
      ) : null}
      {send.state.status === 'error' ? (
        <span className="trust-error">
          <SigningError error={send.state.error} chain="stellar" account={address} title="Trustline not added." />
        </span>
      ) : null}
    </span>
  );
}
