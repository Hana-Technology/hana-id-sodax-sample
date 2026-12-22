import { useHana, useMainnetDemo } from '@hana-id/react';
import type { HanaError } from '@hana-id/web';
import type { ReactNode } from 'react';
import { isDemoOff, refusalText, type DemoView } from '../hana/mainnetDemo';
import type { FlowMode } from '../swap/flow';
import type { DemoChain } from '../tokens';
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

/**
 * A failed signature: Hana's mainnet refusals in plain words, any other error as everywhere else. `action` goes under
 * the explanation (the swap page's "use a smaller amount"); `flow` says whether a swap or a bridge was refused, and
 * `symbol` which token was sent.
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
        <strong>{text.title}</strong>
        {text.body ? ` ${text.body}` : null}
      </p>
      {action ? <div className="actions">{action}</div> : null}
      <ErrorDetails info={text.info} />
    </Notice>
  );
}
