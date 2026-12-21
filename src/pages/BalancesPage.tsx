import { useMainnetDemo } from '@hana-id/react';
import { ArrowSquareOut } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { useDemoAddresses } from '../balances/addresses';
import { BalancesPanel } from '../balances/BalancesPanel';
import { shortAccount, shortHex } from '../balances/format';
import { accountUrl } from '../balances/links';
import { PreviewForm } from '../balances/PreviewForm';
import { useBalances, valueOf } from '../balances/useBalances';
import { useProgress } from '../progress';
import { href } from '../route';
import { CHAIN_NAMES, PAGE_TOKENS } from '../tokens';
import { MainnetDemoStatus, RealFundsWarning } from '../ui/MainnetNotices';
import { PageHead, Panel } from '../ui/Panel';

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
      <PageHead title="Balances on Base, Arbitrum, Sonic and Stellar">
        The same Journear wallets on mainnet: ETH, USDC, EURC and USDT on Base, ETH, USDC and USDT on Arbitrum and S, wS, USDC,
        USDT and WETH on Sonic (the same address on all three), XLM, USDC and EURC on Stellar, with approximate
        USD values. These are the tokens the swap step trades, and the balances it watches after a swap.
      </PageHead>

      <RealFundsWarning />
      <MainnetDemoStatus view={demo} />
      <div style={{ height: 20 }} />

      {mode !== 'hana' ? <PreviewForm /> : null}

      <Panel id="balances" title={mode === 'preview' ? 'Balances (preview, read-only)' : 'Your mainnet balances'}>
        {addresses ? (
          <BalancesPanel balances={balances} addresses={addresses} mode={mode} />
        ) : (
          <p style={{ margin: 0, color: 'var(--ink-soft)' }}>
            Sign in (step 1) to see your Journear wallets here, or preview any public address above.
          </p>
        )}
      </Panel>

      <Panel id="reading" title="How the page reads them" code={READ_CODE} codeTitle="Balances and prices (read-only)">
        <p>
          Balances need no wallet and no Journear call: they are public chain data, read from a public Base RPC and Stellar’s
          Horizon (both configurable in <code>.env.local</code>). Prices come from Sodax’s oracle, so the USD values match
          what Sodax itself shows; they are approximate, and the swap’s real output is the solver’s quote.
        </p>
        <p>
          On Stellar only an asset from the right issuer counts: anyone can issue a token called “USDC”, so the page
          matches Circle’s issuer exactly.
        </p>
      </Panel>

      <Panel id="trustline" title="USDC on Stellar needs a trustline" code={TRUSTLINE_CODE} codeTitle="Sodax builds it, Journear signs it">
        <p>
          A Stellar account can’t hold or receive USDC until it trusts Circle’s issuer: a <code>change_trust</code>{' '}
          operation signed by the account, which locks 0.5 XLM of reserve. A swap that delivers USDC to Stellar fails
          without it, so the swap page asks for it first. “Add USDC trustline” above builds it with Sodax and signs it with
          the Journear Stellar wallet. It is a Stellar mainnet signature, so Journear signs it only while its mainnet demo is on
          for the app (above), under the same per-transaction limit as a swap.
        </p>
      </Panel>

      <Panel id="tokens" title="The tokens, and where they were checked">
        <table className="claims">
          <tbody>
            {PAGE_TOKENS.map((t) => (
              <tr key={t.id}>
                <th>
                  {t.symbol} · {CHAIN_NAMES[t.chain]}
                </th>
                <td>
                  {t.contract ? (
                    <a href={accountUrl('base', t.contract)} target="_blank" rel="noreferrer" className="mono">
                      {shortHex(t.contract, 6)} <ArrowSquareOut size={12} aria-hidden />
                    </a>
                  ) : t.issuer ? (
                    <a href={accountUrl('stellar', t.issuer)} target="_blank" rel="noreferrer" className="mono">
                      issuer {shortAccount(t.issuer, 6)} <ArrowSquareOut size={12} aria-hidden />
                    </a>
                  ) : (
                    <span>native</span>
                  )}
                  <span className="note">
                    {t.source.startsWith('https://') ? (
                      <a href={t.source} target="_blank" rel="noreferrer">
                        Circle’s list
                      </a>
                    ) : (
                      t.source
                    )}
                    {t.chain === 'stellar' ? (
                      <>
                        {' '}
                        · Sodax uses its asset contract <span className="mono">{shortAccount(t.sodaxAddress, 6)}</span>
                      </>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <div className="next">
        <a className="btn btn-primary" href={href('sodax')}>
          Next: swap with Sodax
        </a>
      </div>
    </>
  );
}
