import { useHana, useMainnetDemo } from '@hana-id/react';
import { useEffect } from 'react';
import { useDemoAddresses } from '../balances/addresses';
import { BalancesPanel } from '../balances/BalancesPanel';
import { PreviewForm } from '../balances/PreviewForm';
import { useBalances, valueOf } from '../balances/useBalances';
import { useProgress } from '../progress';
import { href } from '../route';
import { Code } from '../ui/Code';
import { Fold } from '../ui/Fold';
import { MainnetDemoStatus } from '../ui/MainnetNotices';
import { PageHead, Panel } from '../ui/Panel';
import { SignInFirst } from '../ui/SignInFirst';

const READ_CODE = `
// Base: plain RPC reads (viem), no wallet needed.
const client = createPublicClient({ chain: base, transport: http(rpcUrl) });
await client.getBalance({ address });                    // ETH
await client.readContract({ address: USDC, abi: erc20Abi,
  functionName: 'balanceOf', args: [address] });         // USDC, EURC

// Stellar: one Horizon read. 404 = not created yet.
const acct = await fetch(\`\${horizon}/accounts/\${account}\`).then(r => r.json());
acct.balances.find(b => b.asset_type === 'native');      // XLM
acct.balances.find(b => b.asset_code === 'USDC'
  && b.asset_issuer === 'GA5ZSEJYB37…KZVN');             // Circle's USDC only

// USD: Sodax's own price oracle.
await sodax.backendApi.getOracleCandles({
  symbol: 'XLM', interval: '1m', from, to });            // latest close`;

const TRUSTLINE_CODE = `
import { ChainKeys } from '@sodax/sdk';
import { createSodaxStellarProvider } from '@hana-id/sodax';

// Before the click: Sodax builds the change_trust (no limit).
const tx = await sodax.spoke.stellar.requestTrustline({
  srcAddress: addresses.stellar,
  srcChainKey: ChainKeys.STELLAR_MAINNET,
  token: usdc.address,   // its Stellar Asset Contract, C…
  amount: 0n,
  raw: true,
});

// In the click: Journear's approval window opens now.
const wallet = createSodaxStellarProvider(client, {
  networkPassphrase: 'Public Global Stellar Network ; September 2015',
  horizonUrl, sorobanRpcUrl,
});
const hash = await wallet.signAndSendTransaction(tx);
await wallet.waitForTransactionReceipt(hash);`;

export function BalancesPage() {
  const { walletLoading } = useHana();
  const { addresses, mode } = useDemoAddresses();
  const balances = useBalances(addresses);
  const { markDone } = useProgress();
  const demo = useMainnetDemo();
  const loaded = !!valueOf(balances.base) && !!valueOf(balances.stellar);

  useEffect(() => {
    if (mode === 'hana' && loaded) markDone('balances');
  }, [mode, loaded, markDone]);

  return (
    <>
      <PageHead title="Balances">Your wallets on Base, Arbitrum, Sonic and Stellar mainnet.</PageHead>

      <MainnetDemoStatus view={demo} />

      {mode === 'none' ? <SignInFirst what="see your balances" /> : null}
      {mode !== 'hana' && !walletLoading ? <PreviewForm /> : null}

      {addresses ? (
        <Panel id="balances" title={mode === 'preview' ? 'Preview' : 'Your balances'}>
          <BalancesPanel balances={balances} addresses={addresses} mode={mode} />
        </Panel>
      ) : null}

      <Fold summary="For developers" className="fold-section">
        <Code code={READ_CODE} title="Balances and prices (read-only)" />
        <Code code={TRUSTLINE_CODE} title="A Stellar trustline: Sodax builds it, Journear signs it" />
      </Fold>

      <div className="next">
        <a className="btn btn-primary" href={href('sodax')}>
          Next: swap with Sodax
        </a>
      </div>
    </>
  );
}
