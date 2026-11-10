import { CheckCircle, Info, Warning, WarningCircle, WarningOctagon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useHana } from '@hana-id/react';
import { BUSY_ADVICE, BUSY_TITLE, describeError, supportLine, type ErrorInfo, type LimitedAction } from '../hana/errors';
import { CopyButton } from './CopyButton';

/** The bold start of a long-limit notice when the caller gives no title. */
export const LIMIT_TITLE = 'Limit reached.';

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
 * A limit, a quota or an outage (`isBusy` in src/hana/errors.ts): the same friendly line everywhere. `detail` is the
 * technical side in small print (a code, the service's own message); `children` go between the two (a "Try again").
 * The page never retries by itself: trying again is the user's click.
 */
export function BusyNotice({ detail, children }: { detail?: ReactNode; children?: ReactNode }) {
  return (
    <Notice tone="warn">
      <p>
        <strong>{BUSY_TITLE}</strong> {BUSY_ADVICE}
      </p>
      {children}
      {detail ? (
        <div className="details">
          <span>{detail}</span>
        </div>
      ) : null}
    </Notice>
  );
}

/**
 * Any Hana (or Hana-adapter) failure, in plain words, with the details Hana's support asks for: the error code, its
 * reason, the API request ID when there is one and the user's Support ID. A limit or an outage reads as "busy"; a limit
 * with a long wait (a key export's, identity tokens': name the call with `action`) says what it is and when to retry.
 */
export function ErrorNotice({ error, title, action }: { error: unknown; title?: string; action?: LimitedAction }) {
  const { supportId } = useHana();
  return <ErrorNoticeView info={describeError(error, action)} title={title} supportId={supportId} />;
}

/** ErrorNotice without the Hana context: what it shows for a described error and a Support ID. */
export function ErrorNoticeView({ info, title, supportId }: { info: ErrorInfo; title?: string; supportId: string | null }) {
  if (info.limit)
    return (
      <Notice tone="warn">
        <p>
          <strong>{title ?? LIMIT_TITLE}</strong> {info.limit}
        </p>
        <ErrorDetailsView info={info} supportId={supportId} />
      </Notice>
    );
  if (info.demoBusy)
    return (
      <BusyNotice>
        <ErrorDetailsView info={info} supportId={supportId} />
      </BusyNotice>
    );
  return (
    <Notice tone="error">
      <p>
        <strong>{title ?? 'That didn’t work.'}</strong> {info.hint}
      </p>
      <ErrorDetailsView info={info} supportId={supportId} />
    </Notice>
  );
}

/** The code, reason, Hana's values (a cap refusal), request ID and a "Copy details for support" button. */
export function ErrorDetails({ info }: { info: ErrorInfo }) {
  const { supportId } = useHana();
  return <ErrorDetailsView info={info} supportId={supportId} />;
}

export function ErrorDetailsView({ info, supportId }: { info: ErrorInfo; supportId: string | null }) {
  return (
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
      {info.usd && info.capUsd ? (
        <span>
          Hana’s value <code>{info.usd}</code> / cap <code>{info.capUsd}</code>
        </span>
      ) : null}
      {info.requestId ? (
        <span>
          Request ID <code>{info.requestId}</code>
        </span>
      ) : null}
      <CopyButton value={supportLine(info, supportId)} label="Copy details for support" />
    </div>
  );
}
