// The stand-in widget's wallet picker. The flow and the lists are Sodax's wallet kit's own: `useWalletModal` (its
// headless connect flow: chain, then wallet, then connecting, success or error), `useChainGroups` (the chains),
// `useXConnectorsByChain` and `sortConnectors` (each chain's wallets). The kit ships no dialog of its own, so only
// what you see is drawn here.
import {
  sortConnectors,
  useChainGroups,
  useConnectedChains,
  useWalletModal,
  useXConnectorsByChain,
  useXDisconnect,
  type XConnector,
} from '@sodax/wallet-sdk-react';
import { useEffect, useRef, useState } from 'react';
import { short } from '../demo/log.ts';

const CHAIN_NOTE: Record<string, string> = {
  EVM: 'Base, Ethereum and other EVM networks',
  STELLAR: 'Stellar network',
};

function WalletIcon({ src }: { src: string | undefined }) {
  return src ? <img className="w-icon" src={src} alt="" width={28} height={28} /> : <span className="w-icon w-icon-empty" />;
}

/** "Connect wallet", or the connected wallets with a way to disconnect. */
export function ConnectButton() {
  const modal = useWalletModal();
  const { chains, status } = useConnectedChains({ order: ['EVM', 'STELLAR'] });
  const disconnect = useXDisconnect();
  const [menu, setMenu] = useState(false);
  if (status === 'loading') return <button className="w-btn w-btn-ghost" disabled>…</button>;
  if (chains.length === 0) {
    return (
      <button type="button" className="w-btn w-btn-primary" onClick={modal.open}>
        Connect wallet
      </button>
    );
  }
  return (
    <div className="w-connected">
      <button type="button" className="w-chip" aria-expanded={menu} onClick={() => setMenu(m => !m)}>
        {chains.map(c => (
          <span key={c.chainType} className="w-chip-part">
            <WalletIcon src={c.connectorIcon} />
            <span>{short(c.account.address ?? '', 5, 4)}</span>
          </span>
        ))}
      </button>
      {menu ? (
        <div className="w-menu" role="menu">
          {chains.map(c => (
            <button
              key={c.chainType}
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                void disconnect({ xChainType: c.chainType });
              }}
            >
              Disconnect {c.connectorName ?? 'wallet'} ({c.chainType === 'EVM' ? 'EVM' : 'Stellar'})
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(false);
              modal.open();
            }}
          >
            Connect another chain
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The dialog, drawn from the kit's modal state. Rendered once in the widget. */
export function WalletPicker() {
  const modal = useWalletModal({});
  const groups = useChainGroups({ order: ['EVM', 'STELLAR'] });
  const byChain = useXConnectorsByChain();
  const dialog = useRef<HTMLDivElement>(null);
  const { state } = modal;

  useEffect(() => {
    if (state.kind === 'success') modal.close();
  }, [state.kind, modal]);
  useEffect(() => {
    if (state.kind === 'closed') return;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && modal.close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.kind, modal]);

  if (state.kind === 'closed' || state.kind === 'success') return null;

  let title = 'Connect a wallet';
  let body: React.ReactNode;
  if (state.kind === 'chainSelect') {
    title = 'Choose a network';
    body = (
      <ul className="w-list">
        {groups.map(g => (
          <li key={g.chainType}>
            <button type="button" className="w-row" onClick={() => modal.selectChain(g.chainType)}>
              <span className="w-row-text">
                <strong>{g.displayName}</strong>
                <small>{CHAIN_NOTE[g.chainType] ?? ''}</small>
              </span>
              {g.isConnected ? <span className="w-tag">Connected</span> : <span aria-hidden="true">›</span>}
            </button>
          </li>
        ))}
      </ul>
    );
  } else if (state.kind === 'walletSelect') {
    const list = sortConnectors(byChain[state.chainType] ?? []);
    title = `${state.chainType === 'EVM' ? 'EVM' : 'Stellar'} wallets`;
    body =
      list.length === 0 ? (
        <p className="w-empty">No wallet found in this browser.</p>
      ) : (
        <ul className="w-list" data-testid={`wallets-${state.chainType}`}>
          {list.map(c => (
            <li key={c.id}>
              <button type="button" className="w-row" onClick={() => void modal.selectWallet(c as XConnector)}>
                <WalletIcon src={c.icon} />
                <span className="w-row-text">
                  <strong>{c.name}</strong>
                </span>
                <span aria-hidden="true">›</span>
              </button>
            </li>
          ))}
        </ul>
      );
  } else if (state.kind === 'connecting') {
    title = `Waiting for ${state.connector.name}`;
    body = (
      <div className="w-wait">
        <WalletIcon src={state.connector.icon} />
        <p>Continue in the window {state.connector.name} opened. If no window appeared, look for a button on the page.</p>
      </div>
    );
  } else {
    title = 'That didn’t work';
    body = (
      <div className="w-wait">
        <p>{state.error.message}</p>
        <button type="button" className="w-btn w-btn-primary" onClick={() => void modal.retry()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="w-overlay" onClick={e => e.target === e.currentTarget && modal.close()}>
      <div className="w-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialog}>
        <div className="w-dialog-head">
          {state.kind !== 'chainSelect' ? (
            <button type="button" className="w-icon-btn" aria-label="Back" onClick={modal.back}>
              ‹
            </button>
          ) : (
            <span />
          )}
          <h3>{title}</h3>
          <button type="button" className="w-icon-btn" aria-label="Close" onClick={modal.close}>
            ×
          </button>
        </div>
        {body}
      </div>
    </div>
  );
}
