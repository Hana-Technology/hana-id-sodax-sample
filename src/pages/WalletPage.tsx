import { useHana, useWallet } from '@hana-id/react';
import type { HanaEthereumProvider } from '@hana-id/web';
import { ArrowSquareOut } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatEther } from 'viem';
import { BASE_SEPOLIA, STELLAR_TESTNET } from '../hana/config';
import { balanceWei } from '../hana/evm';
import { stellarTestnetBalance } from '../hana/stellar';
import { useProgress } from '../progress';
import { href } from '../route';
import { CopyButton } from '../ui/CopyButton';
import { Notice } from '../ui/Notice';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';

const ADDRESSES_CODE = `
const { addresses, supportId } = useHana();
addresses;  // { stellar: 'G…', evm: '0x…' } or null
supportId;  // 'HANA-XXXX-XXXX' while signed in

// Or per chain, with the signer / EIP-1193 provider:
const { address, signer } = useWallet('stellar'); // hana.stellar
const { address, provider } = useWallet('evm');   // hana.ethereum

// Read-only calls go to your RPC through the provider:
await provider.request({
  method: 'eth_getBalance', params: [address, 'latest'],
});`;

const SUPPORT_CODE = `
// Show it where users look for help. Send it to Hana
// with the error's request ID when you escalate.
const { supportId } = useHana();
client.on('supportIdChanged', (id) => …);

// The same user's User ID is the identity token's sub
// (step 4): HANA-XXXX-XXXX is its short form.`;

type Balance = { state: 'loading' } | { state: 'ok'; text: string } | { state: 'error' };

function useBalances(evm: string | null, stellar: string | null, provider: HanaEthereumProvider | null) {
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
  if (b.state === 'error') return <span>Balance unavailable</span>;
  return <span>{b.text}</span>;
}

export function WalletPage() {
  const { status, addresses, supportId } = useHana();
  const { provider } = useWallet('evm');
  const { markDone } = useProgress();
  const { evmBal, xlmBal } = useBalances(addresses?.evm ?? null, addresses?.stellar ?? null, provider);

  useEffect(() => {
    if (addresses) markDone('wallet');
  }, [addresses, markDone]);

  if (status !== 'logged_in' || !addresses) {
    return (
      <>
        <PageHead title="Your wallet">The addresses Hana ID derives for the signed-in user, on every device they use.</PageHead>
        <SignInFirst what="see your wallet" />
      </>
    );
  }

  return (
    <>
      <PageHead title="Your wallet">
        One sign-in, two wallets. The addresses are the same on every device for this user in this app, and different in
        any other app.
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
        <Notice tone="info">
          <p>
            Test networks only. A test app’s keys come from the NEAR testnet MPC and may change before Hana’s address
            freeze, so never send real funds here. There is no NEAR wallet: NEAR is where Hana derives the keys.
          </p>
        </Notice>
      </Panel>

      <Panel id="support" title="Support ID" code={SUPPORT_CODE} codeTitle="Support ID">
        {supportId ? (
          <>
            <div className="big-id">{supportId}</div>
            <p style={{ margin: '8px 0 12px', color: 'var(--ink-soft)' }}>
              Users read this out when they ask for help. It carries no address or email and can’t be used to act on the
              wallet.
            </p>
            <CopyButton value={supportId} label="Copy Support ID" />
          </>
        ) : (
          <p style={{ margin: 0, color: 'var(--ink-soft)' }}>
            This session has no Support ID yet. It arrives with the next sign-in (sessions saved by an older Hana release
            don’t carry one).
          </p>
        )}
      </Panel>

      <div className="next">
        <a className="btn btn-primary" href={href('sign')}>
          Next: sign something
        </a>
      </div>
    </>
  );
}
