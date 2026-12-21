import { useHana, useMainnetDemo } from '@hana-id/react';
import type { HanaError } from '@hana-id/web';
import type { ReactNode } from 'react';
import { formatUsd } from '../balances/format';
import { isMainnetRefusal } from '../hana/errors';
import { demoRules, refusalText, type DemoRules, type DemoView } from '../hana/mainnetDemo';
import type { FlowMode } from '../swap/flow';
import type { DemoChain } from '../tokens';
import { ErrorDetails, ErrorNotice, Notice } from './Notice';

export { isMainnetRefusal };

/** The warning Hana's mainnet demo asks every page that moves mainnet funds to show. */
export function RealFundsWarning() {
  return (
    <Notice tone="danger">
      <p>
        <strong>Real funds, test custody: these funds may be lost.</strong> These are Base, Arbitrum, Sonic and Stellar mainnet balances in
        a wallet whose keys come from Journear’s test (NEAR testnet) MPC. Keep less than $10 in it and swap less than $10 at a
        time.
      </p>
    </Notice>
  );
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The prices Hana values with right now, each with its source, or today's note when the vault doesn't send them. */
function PricesInForce({ rules }: { rules: DemoRules }) {
  if (!rules.prices)
    return (
      <>
        Journear’s own prices for ETH, XLM, USDC and EURC (reviewed {rules.pricesReviewedAt}, used until {dateFmt.format(rules.pricesValidUntil)}),
        deliberately high: Journear can value a swap above the page’s estimate
      </>
    );
  return (
    <>
      {rules.prices.map((p, i) => (
        <span key={p.symbol}>
          {i > 0 ? ', ' : ''}
          {p.symbol} {formatUsd(p.usd)} <span className="muted small">({p.source})</span>
        </span>
      ))}
      <br />
      <span className="muted small">
        {rules.pricesSource === 'live'
          ? `Live: CoinGecko’s market price plus 5%, rounded up, within a band per asset${rules.pricesAt ? ` (as of ${timeFmt.format(rules.pricesAt)})` : ''}.`
          : `Fixed: Journear’s reviewed table (reviewed ${rules.pricesReviewedAt}, used until ${dateFmt.format(rules.pricesValidUntil)}), where no live price is available.`}{' '}
        The vault values each request with exactly these.
      </span>
    </>
  );
}

/**
 * Whether Hana's mainnet demo is on for this app (`hana.mainnetDemo`), and its rules when it is. Shown under the red
 * warning on every page that signs on mainnet.
 */
export function MainnetDemoStatus({ view }: { view: DemoView }) {
  const { error } = useHana();
  if (!view.demo && !view.known) {
    if (error && (error as HanaError).code === 'vault_unavailable')
      return (
        <Notice tone="warn">
          <p>
            <strong>Journear didn’t load, so the page can’t tell whether the mainnet demo is on.</strong> Reload the page; if it
            keeps happening, check the error on the Connect page.
          </p>
        </Notice>
      );
    return (
      <Notice tone="info">
        <p>Checking with Journear whether its mainnet demo is on for this app…</p>
      </Notice>
    );
  }
  if (!view.demo)
    return (
      <Notice tone="info">
        <p>
          <strong>Journear’s mainnet demo is off for this app.</strong> This is a test app (pk_test_ key): Journear signs for test
          networks only, so it refuses every mainnet signature on this page before anything is signed (<code>4100</code>,{' '}
          <code>mainnet_not_allowed</code>). Balances, quotes and building the swap are read-only and work. Journear turns the
          demo on only for its own sandbox demo app; the page updates by itself when it changes.
        </p>
      </Notice>
    );
  const rules = demoRules(view.demo);
  return (
    <Notice tone="good">
      <p>
        <strong>Journear’s mainnet demo is on for this app.</strong> Journear signs these mainnet requests one at a time, each in its
        own window with the same red warning, and refuses anything outside the rules before any window opens:
      </p>
      <dl className="kv demo-rules">
        <dt>Networks</dt>
        <dd>{rules.networks.length ? rules.networks.join(', ') : 'none'}</dd>
        <dt>Per transaction</dt>
        <dd>
          At most <strong>{rules.capText}</strong>, fee included
        </dd>
        <dt>Valued with</dt>
        <dd>
          <PricesInForce rules={rules} />
        </dd>
      </dl>
    </Notice>
  );
}

/**
 * A failed signature: Hana's mainnet refusals explained in plain words (with Hana's value and cap when over it), any
 * other error with the support details. `action` goes under the explanation (the swap page's "use a smaller amount");
 * `flow` says whether a swap or a bridge was refused, and `symbol` which token was sent.
 */
export function SigningError({
  error,
  chain,
  title = 'Not signed.',
  action,
  flow,
  symbol,
}: {
  error: unknown;
  chain: DemoChain;
  title?: string;
  action?: ReactNode;
  flow?: FlowMode;
  symbol?: string;
}) {
  const view = useMainnetDemo();
  const text = refusalText(error, view, chain, flow, symbol);
  if (!text) return <ErrorNotice error={error} title={title} />;
  return (
    <Notice tone={text.tone}>
      <p>
        <strong>{text.title}</strong> {text.body}
      </p>
      {action ? <div className="actions">{action}</div> : null}
      <ErrorDetails info={text.info} />
    </Notice>
  );
}
