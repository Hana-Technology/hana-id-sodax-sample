// The stand-in widget's wallet picker. The flow and the lists are Sodax's wallet kit's own: `useWalletModal` (its
// headless connect flow: chain, then wallet, then connecting, success or error), `useChainGroups` (the chains),
// `useXConnectorsByChain` and `sortConnectors` (each chain's wallets). The kit ships no dialog of its own, so only
// what you see is drawn here, and the EVM list leaves out Journear Passport's connector while it is off (shown.ts).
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
import { signOutOfJournear, useJournearSignIn } from '../journear/index.tsx';
import { shownWallets, useJournearShown } from './shown.ts';
import { CHAIN_NAME } from './testnets.ts';

const CHAIN_NOTE: Record<string, string> = {
  EVM: 'Base, Ethereum and other EVM networks',
  STELLAR: 'Stellar network',
  SOLANA: 'Solana devnet (a test network)',
  SUI: 'Sui testnet (a test network)',
};

/**
 * True while the user is signed in to Journear Passport and the kit's own connection is still on its way: its window
 * has closed, and the wallet follows by itself. The widget shows them as connected meanwhile.
 */
export function useJournearComing(): boolean {
  const { state } = useWalletModal();
  const { chains } = useConnectedChains();
  const { signedIn, loading } = useJournearSignIn();
  const connecting = state.kind === 'connecting' && state.connector.name === 'Journear Passport';
  return chains.length === 0 && signedIn && (loading || connecting);
}

function WalletIcon({ src }: { src: string | undefined }) {
  return src ? <img className="w-icon" src={src} alt="" width={28} height={28} /> : <span className="w-icon w-icon-empty" />;
}

/** "Connect wallet", or a "Connected" pill; a click shows the addresses and Disconnect. */
export function ConnectButton() {
  const modal = useWalletModal();
  const { chains, status } = useConnectedChains({ order: ['EVM', 'STELLAR'] });
  const groups = useChainGroups();
  const disconnect = useXDisconnect();
  const coming = useJournearComing();
  const { early, loading } = useJournearSignIn();
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Close on a click outside or Escape.
  useEffect(() => {
    if (!menu) return;
    const out = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
    };
    document.addEventListener('mousedown', out);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', out);
      document.removeEventListener('keydown', esc);
    };
  }, [menu]);
  if (status === 'loading') return <button className="w-btn w-btn-ghost" disabled>…</button>;
  if (chains.length === 0 && !coming) {
    return (
      <button type="button" className="w-btn w-btn-primary" onClick={modal.open}>
        Connect wallet
      </button>
    );
  }
  const all = coming || chains.length >= groups.length;
  // Journear Passport's early addresses are already short (the same form as below), and not for copying yet.
  const rows = coming
    ? [
        ...(early?.evm ? [{ chainType: 'EVM', address: early.evm }] : []),
        ...(early?.stellar ? [{ chainType: 'STELLAR', address: early.stellar }] : []),
      ]
    : chains.map(c => ({ chainType: c.chainType as string, address: short(c.account.address ?? '', c.chainType === 'STELLAR' ? 5 : 6, 4) }));
  return (
    <div className="w-connected" ref={box}>
      <button type="button" className="w-chip" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(m => !m)}>
        {coming || loading ? <span className="w-spin" role="img" aria-label="Still loading" /> : <WalletIcon src={chains[0]?.connectorIcon} />}
        <span>Connected</span>
      </button>
      {menu ? (
        <div className="w-menu" role="menu" aria-label="Your connected wallet">
          {rows.length > 0 ? (
            <ul className={coming ? 'w-menu-list w-menu-coming' : 'w-menu-list'}>
              {rows.map(r => (
                <li key={r.chainType}>
                  <span className="w-menu-chain">{`${CHAIN_NAME[r.chainType] ?? r.chainType} address`}</span>
                  <span className="w-menu-addr">{r.address}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {all ? null : (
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
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(false);
              if (coming) {
                // The kit has nothing to disconnect yet: end the sign-in, and the attempt the kit still waits for.
                modal.close();
                signOutOfJournear();
              }
              for (const c of chains) void disconnect({ xChainType: c.chainType });
            }}
          >
            Disconnect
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
  const showJournear = useJournearShown();
  const dialog = useRef<HTMLDivElement>(null);
  const { state } = modal;
  const { signedIn } = useJournearSignIn();
  // Signed in: nothing left for the user to do, so nothing to wait at. The kit goes on connecting behind it, and an
  // error still opens the dialog.
  const hidden = state.kind === 'connecting' && signedIn && state.connector.name === 'Journear Passport';

  useEffect(() => {
    if (state.kind === 'success') modal.close();
  }, [state.kind, modal]);
  useEffect(() => {
    if (state.kind === 'closed' || hidden) return; // hidden: Escape must not end the kit's attempt
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && modal.close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.kind, modal, hidden]);

  if (state.kind === 'closed' || state.kind === 'success' || hidden) return null;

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
    const all = byChain[state.chainType] ?? [];
    const list = sortConnectors(state.chainType === 'EVM' ? shownWallets(all, showJournear) : all);
    title = `${CHAIN_NAME[state.chainType] ?? state.chainType} wallets`;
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
