import type { ReactNode } from 'react';
import { isMainnetRefusal } from '../hana/errors';
import { demoRules, refusalText, type DemoState } from '../hana/mainnetDemo';
import { useMainnetDemo } from '../hana/useMainnetDemo';
import type { DemoChain } from '../tokens';
import { ErrorDetails, ErrorNotice, Notice } from './Notice';

export { isMainnetRefusal };

/** The warning Hana's mainnet demo asks every page that moves mainnet funds to show. */
export function RealFundsWarning() {
  return (
    <Notice tone="danger">
      <p>
        <strong>Real funds, test custody: these funds may be lost.</strong> These are Base and Stellar mainnet balances in
        a wallet whose keys come from Hana’s test (NEAR testnet) MPC. Keep less than $10 in it and swap less than $10 at a
        time.
      </p>
    </Notice>
  );
}

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Whether Hana's mainnet demo is on for this app (`hana.mainnetDemo`), and its rules when it is. Shown under the red
 * warning on every page that signs on mainnet.
 */
export function MainnetDemoStatus({ state: s }: { state: DemoState }) {
  if (s.status === 'checking')
    return (
      <Notice tone="info">
        <p>Checking with Hana whether its mainnet demo is on for this app…</p>
      </Notice>
    );
  if (s.status === 'unknown')
    return (
      <Notice tone="warn">
        <p>
          <strong>Hana didn’t load, so the page can’t tell whether the mainnet demo is on.</strong> Reload the page; if it
          keeps happening, check the error on the Connect page.
        </p>
      </Notice>
    );
  if (s.status === 'off')
    return (
      <Notice tone="info">
        <p>
          <strong>Hana’s mainnet demo is off for this app.</strong> This is a test app (pk_test_ key): Hana signs for test
          networks only, so it refuses every mainnet signature on this page before anything is signed (<code>4100</code>,{' '}
          <code>mainnet_not_allowed</code>). Balances, quotes and building the swap are read-only and work. Hana turns the
          demo on only for its own sandbox demo app; the page updates by itself when it changes.
        </p>
      </Notice>
    );
  const rules = demoRules(s.demo);
  return (
    <Notice tone="good">
      <p>
        <strong>Hana’s mainnet demo is on for this app.</strong> Hana signs these mainnet requests one at a time, each in its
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
          Hana’s own prices for ETH, XLM, USDC and EURC (reviewed {rules.pricesReviewedAt}, used until{' '}
          {dateFmt.format(rules.pricesValidUntil)}), deliberately high: Hana can value a swap above the page’s estimate
        </dd>
      </dl>
    </Notice>
  );
}

/**
 * A failed signature: Hana's mainnet refusals explained in plain words (with Hana's value and cap when over it), any
 * other error with the support details. `action` goes under the explanation (the swap page's "use a smaller amount").
 */
export function SigningError({ error, chain, title = 'Not signed.', action }: { error: unknown; chain: DemoChain; title?: string; action?: ReactNode }) {
  const state = useMainnetDemo();
  const text = refusalText(error, state, chain);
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
