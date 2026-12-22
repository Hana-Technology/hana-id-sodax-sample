import { useHana, useWallet } from '@hana-id/react';
import type { HanaEthereumProvider } from '@hana-id/web';
import { ArrowSquareOut } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatEther } from 'viem';
import { BASE_SEPOLIA, NEAR_TESTNET, STELLAR_TESTNET } from '../hana/config';
import { balanceWei } from '../hana/evm';
import { stellarTestnetBalance } from '../hana/stellar';
import { BalancesPanel } from '../balances/BalancesPanel';
import { useBalances } from '../balances/useBalances';
import { useProgress } from '../progress';
import { href } from '../route';
import { CopyButton } from '../ui/CopyButton';
import { ErrorNoticeView } from '../ui/Notice';
import { describeError } from '../hana/errors';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';

const ADDRESSES_CODE = `
const { addresses, supportId } = useHana();
addresses;  // { stellar: 'G…', evm: '0x…', near: '6e5e…' }
supportId;  // 'HANA-XXXX-XXXX' while signed in

// Or per chain, with the signer / EIP-1193 provider:
const { address, signer } = useWallet('stellar'); // hana.stellar
const { address, provider } = useWallet('evm');   // hana.ethereum

// Read-only calls go to your RPC through the provider:
await provider.request({
  method: 'eth_getBalance', params: [address, 'latest'],
});`;

const SUPPORT_CODE = `
// Show it where users look for help. Send it to Journear
// with the error's request ID when you escalate.
const { supportId } = useHana();
client.on('supportIdChanged', (id) => …);

// The same user's User ID is the identity token's sub
// (step 4): HANA-XXXX-XXXX is its short form.`;

const EXPORT_CODE = `
// In the click handler, before any await: it opens Journear's window.
const { exportKey } = useHana();
await exportKey('evm'); // or 'stellar'

// Resolves null: no SDK method ever returns a key. Journear shows it in
// its own window, after a fresh sign-in and a typed confirmation.`;

function ExportPanel() {
  const { exportKey, supportId } = useHana();
  const [error, setError] = useState<unknown>(null);
  const start = (chain: 'evm' | 'stellar') => {
    setError(null);
    // Called straight from the click, so the browser lets Hana open its window.
    exportKey(chain).catch((e: unknown) => {
      if (describeError(e).rpcCode !== 4001) setError(e); // 4001: the user closed the window
    });
  };
  return <ExportPanelView start={start} error={error} supportId={supportId} />;
}

/** The export panel without the Hana context: `start` runs in the click. */
export function ExportPanelView({ start, error, supportId }: { start(chain: 'evm' | 'stellar'): void; error: unknown; supportId: string | null }) {
  return (
    <Panel id="export" title="Export private key" code={EXPORT_CODE} codeTitle="Export a key">
      <p style={{ marginTop: 0 }}>
        Use this wallet in another app. Journear shows the key in its own window, after you sign in again.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="btn" onClick={() => start('evm')}>
          Export EVM key
        </button>
        <button type="button" className="btn" onClick={() => start('stellar')}>
          Export Stellar key
        </button>
      </div>
      {/* A limit is usually shown in Hana's export window; if it reaches the page, it says the wait (3 an hour). */}
      {error ? <ErrorNoticeView info={describeError(error, 'key_export')} title="The key wasn’t exported." supportId={supportId} /> : null}
    </Panel>
  );
}

type Balance = { state: 'loading' } | { state: 'ok'; text: string } | { state: 'error' };

function useTestnetBalances(evm: string | null, stellar: string | null, provider: HanaEthereumProvider | null) {
  const [evmBal, setEvmBal] = useState<Balance>({ state: 'loading' });
  const [xlmBal, setXlmBal] = useState<Balance>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    if (evm && provider) {
      balanceWei(provider, evm).then(
        (wei) => live && setEvmBal({ state: 'ok', text: `${formatEther(wei)} ETH` }),
        () => live && setEvmBal({ state: 'error' }),
      );
    }
    if (stellar) {
      stellarTestnetBalance(stellar).then(
        (xlm) => live && setXlmBal({ state: 'ok', text: xlm === null ? 'Not funded yet' : `${xlm} XLM` }),
        () => live && setXlmBal({ state: 'error' }),
      );
    }
    return () => {
      live = false;
    };
  }, [evm, stellar, provider]);
  return { evmBal, xlmBal };
}

function BalanceText({ b }: { b: Balance }) {
  if (b.state === 'loading') return <span className="skeleton" style={{ width: 90, display: 'inline-block' }} aria-label="Loading balance" />;
  if (b.state === 'error') return <span>unavailable</span>;
  return <span>{b.text}</span>;
}

export function WalletPage() {
  const { status, addresses, supportId } = useHana();
  const { provider } = useWallet('evm');
  const { markDone } = useProgress();
  const { evmBal, xlmBal } = useTestnetBalances(addresses?.evm ?? null, addresses?.stellar ?? null, provider);
  // The same wallets on mainnet, for the Sodax demo (the Balances step shows more).
  const mainnet = useBalances(addresses ? { evm: addresses.evm, stellar: addresses.stellar } : null);

  useEffect(() => {
    if (addresses) markDone('wallet');
  }, [addresses, markDone]);

  if (status !== 'logged_in' || !addresses) {
    return (
      <>
        <PageHead title="Your wallet">One sign-in, three wallets: EVM, Stellar and NEAR.</PageHead>
        <SignInFirst what="see your wallet" />
      </>
    );
  }

  return (
    <>
      <PageHead title="Your wallet">
        One sign-in, three wallets: EVM, Stellar and NEAR.
      </PageHead>

      <Panel id="addresses" title="Addresses" code={ADDRESSES_CODE} codeTitle="Read the wallet">
        <div className="wallet">
          <div className="wallet-head">
            <span className="wallet-chain">EVM</span>
            <span className="wallet-net">Base Sepolia, and any EVM chain</span>
          </div>
          <div className="wallet-address">{addresses.evm}</div>
          <div className="wallet-tools">
            <CopyButton value={addresses.evm} label="Copy address" />
            <a href={`${BASE_SEPOLIA.explorer}/address/${addresses.evm}`} target="_blank" rel="noreferrer">
              Basescan <ArrowSquareOut size={13} aria-hidden />
            </a>
            <span style={{ color: 'var(--muted)' }}>
              Balance <BalanceText b={evmBal} />
            </span>
          </div>
        </div>
        <div className="wallet">
          <div className="wallet-head">
            <span className="wallet-chain">Stellar</span>
            <span className="wallet-net">Stellar testnet</span>
          </div>
          <div className="wallet-address">{addresses.stellar}</div>
          <div className="wallet-tools">
            <CopyButton value={addresses.stellar} label="Copy address" />
            <a href={`${STELLAR_TESTNET.explorer}/account/${addresses.stellar}`} target="_blank" rel="noreferrer">
              StellarExpert <ArrowSquareOut size={13} aria-hidden />
            </a>
            <span style={{ color: 'var(--muted)' }}>
              Balance <BalanceText b={xlmBal} />
            </span>
          </div>
        </div>
        {addresses.near ? (
          <div className="wallet">
            <div className="wallet-head">
              <span className="wallet-chain">NEAR</span>
              <span className="wallet-net">NEAR testnet</span>
            </div>
            <div className="wallet-address">{addresses.near}</div>
            <div className="wallet-tools">
              <CopyButton value={addresses.near} label="Copy account" />
              <a href={`${NEAR_TESTNET.explorer}/address/${addresses.near}`} target="_blank" rel="noreferrer">
                NearBlocks <ArrowSquareOut size={13} aria-hidden />
              </a>
              <a href={href('near')}>Use it on the NEAR step</a>
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel id="mainnet" title="The same wallets on mainnet">
        <BalancesPanel balances={mainnet} addresses={{ evm: addresses.evm, stellar: addresses.stellar }} mode="hana" />
      </Panel>

      <Panel id="support" title="Support ID" code={SUPPORT_CODE} codeTitle="Support ID">
        {supportId ? (
          <>
            <div className="big-id">{supportId}</div>
            <p style={{ margin: '8px 0 12px', color: 'var(--ink-soft)' }}>
              Give this to support when you ask for help.
            </p>
            <CopyButton value={supportId} label="Copy Support ID" />
          </>
        ) : (
          <p style={{ margin: 0, color: 'var(--ink-soft)' }}>
            No Support ID yet. Sign in again to get one.
          </p>
        )}
      </Panel>

      <ExportPanel />

      <div className="next">
        <a className="btn btn-primary" href={href('sign')}>
          Next: sign something
        </a>
      </div>
    </>
  );
}
