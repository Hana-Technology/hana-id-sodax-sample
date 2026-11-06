import { CheckCircle, Info, Warning, WarningCircle, WarningOctagon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useHana } from '@hana-id/react';
import { describeError, supportLine } from '../hana/errors';
import { CopyButton } from './CopyButton';

const ICONS = { info: Info, warn: Warning, error: WarningCircle, good: CheckCircle, danger: WarningOctagon } as const;

export function Notice({ tone, children }: { tone: keyof typeof ICONS; children: ReactNode }) {
  const Icon = ICONS[tone];
  return (
    <div className="notice" data-tone={tone} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={18} weight="fill" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

/**
 * Any Hana (or Hana-adapter) failure, in plain words, with the details Hana's support asks for: the error code, its
 * reason, the API request ID when there is one (D405) and the user's Support ID.
 */
export function ErrorNotice({ error, title }: { error: unknown; title?: string }) {
  const { supportId } = useHana();
  const info = describeError(error);
  return (
    <Notice tone="error">
      <p>
        <strong>{title ?? 'That didn’t work.'}</strong> {info.hint}
      </p>
      <div className="details">
        <span>
          Code <code>{info.code}</code>
          {info.rpcCode !== null ? (
            <>
              {' '}
              (<code>{info.rpcCode}</code>)
            </>
          ) : null}
        </span>
        {info.reason ? (
          <span>
            Reason <code>{info.reason}</code>
          </span>
        ) : null}
        {info.requestId ? (
          <span>
            Request ID <code>{info.requestId}</code>
          </span>
        ) : null}
        <CopyButton value={supportLine(info, supportId)} label="Copy details for support" />
      </div>
    </Notice>
  );
}
