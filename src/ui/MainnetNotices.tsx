import { useHana, useMainnetDemo } from '@hana-id/react';
import type { HanaError } from '@hana-id/web';
import type { ReactNode } from 'react';
import { accountUrl, EXPLORER_NAMES } from '../balances/links';
import { cantPayFee, describeError, isRefusal, maybeSent } from '../hana/errors';
import { isDemoOff, refusalText, type DemoView } from '../sodax/mainnetDemo';
import type { FlowMode } from '../swap/flow';
import { CHAIN_NAMES, gasToken, type DemoChain } from '../sodax/tokens';
import { ErrorDetails, ErrorNotice, Notice } from './Notice';

/**
 * Says so when nothing can be signed on mainnet: Hana's mainnet demo is off for this app (`hana.mainnetDemo`), or
 * Journear didn't load. Nothing otherwise.
 */
export function MainnetDemoStatus({ view }: { view: DemoView }) {
  const { error } = useHana();
  const off = isDemoOff(view);
  if (!off && (view.demo || (error as HanaError | null)?.code !== 'vault_unavailable')) return null;
  return (
    <div className="page-notice">
      <Notice tone={off ? 'info' : 'error'}>
        <p>{off ? 'Mainnet signing is off for this app: ask Journear to turn it on.' : 'Journear didn’t load. Reload the page.'}</p>
      </Notice>
    </div>
  );
}

const Explorer = ({ chain, account }: { chain: DemoChain; account?: string }) =>
  account ? (
    <a href={accountUrl(chain, account)} target="_blank" rel="noreferrer">
      {EXPLORER_NAMES[chain]}
    </a>
  ) : (
    EXPLORER_NAMES[chain]
  );

/** A swap or bridge started before a reload, or in another tab, whose result this page never got. */
export function UnknownNotice({ noun, chain, account, action }: { noun: string; chain: DemoChain; account?: string; action: ReactNode }) {
  return (
    <Notice tone="warn">
      <p>
        This page doesn’t know if your last {noun} went through. Check <Explorer chain={chain} account={account} /> first.
      </p>
      <div className="actions">{action}</div>
    </Notice>
  );
}

/**
 * A failed signature: Hana's mainnet refusals in plain words, any other error as everywhere else. `action` goes under
 * the explanation (the swap page's "use a smaller amount"); `flow` says whether a swap or a bridge was refused, and
 * `symbol` which token was sent. `title` is used only when it was refused; when it may have gone out all the same, it
 * says to check first, with a link to `account`.
 */
export function SigningError({
  error,
  chain,
  title = 'Not signed.',
  action,
  flow,
  symbol,
  account,
}: {
  error: unknown;
  chain: DemoChain;
  title?: string;
  action?: ReactNode;
  flow?: FlowMode;
  symbol?: string;
  account?: string;
}) {
  const view = useMainnetDemo();
  const text = refusalText(error, view, chain, flow, symbol);
  if (!text && cantPayFee(error))
    return (
      <Notice tone="error">
        <p>
          You need a little {gasToken(chain).symbol} on {CHAIN_NAMES[chain]} for the network fee.
        </p>
        <ErrorDetails info={describeError(error)} />
      </Notice>
    );
  if (!text && maybeSent(error))
    return (
      <Notice tone="error">
        <p>
          <strong>That didn’t work.</strong> It may still have gone through: check{' '}
          <Explorer chain={chain} account={account} /> first.
        </p>
        {action ? <div className="actions">{action}</div> : null}
        <ErrorDetails info={describeError(error)} />
      </Notice>
    );
  if (!text) return <ErrorNotice error={error} title={isRefusal(error) ? title : undefined} />;
  return (
    <Notice tone={text.tone}>
      <p>
        <strong>{text.title}</strong>
        {text.body ? ` ${text.body}` : null}
      </p>
      {action ? <div className="actions">{action}</div> : null}
      <ErrorDetails info={text.info} />
    </Notice>
  );
}
