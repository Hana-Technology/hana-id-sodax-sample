import { CheckCircle, Info, Warning, WarningCircle } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useHana } from '@hana-id/react';
import { BUSY_ADVICE, BUSY_TITLE, describeError, supportLine, type ErrorInfo, type LimitedAction } from '../hana/errors';
import { JpAlert, type AlertTone } from '../journear/Alert';
import { CopyButton } from './CopyButton';
import { Fold } from './Fold';

/** The bold start of a long-limit notice when the caller gives no title. */
export const LIMIT_TITLE = 'Limit reached.';

const ICONS = { info: Info, warn: Warning, error: WarningCircle, good: CheckCircle } as const;

/**
 * Whose message it is: 'partner' (the default) is this page's own notice, in the page's style; 'journear' is Journear
 * Passport's, drawn as a Journear alert (src/journear/), for use inside a .jp-scope (the sign-in card).
 */
export type NoticeLook = 'partner' | 'journear';

const JP_TONE: Record<keyof typeof ICONS, AlertTone> = { info: 'info', warn: 'warning', error: 'danger', good: 'success' };

export function Notice({ tone, children, look = 'partner' }: { tone: keyof typeof ICONS; children: ReactNode; look?: NoticeLook }) {
  if (look === 'journear') return <JpAlert tone={JP_TONE[tone]}>{children}</JpAlert>;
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
 * technical side, folded (a code, the service's own message); `children` go between the two (a "Try again").
 * The page doesn't retry these by itself: trying again is the user's click.
 */
export function BusyNotice({ detail, children, look }: { detail?: ReactNode; children?: ReactNode; look?: NoticeLook }) {
  return (
    <Notice tone="warn" look={look}>
      <p>
        <strong>{BUSY_TITLE}</strong> {BUSY_ADVICE}
      </p>
      {children}
      {detail ? (
        <Fold summary="Details">
          <div className="details">
            <span>{detail}</span>
          </div>
        </Fold>
      ) : null}
    </Notice>
  );
}

/**
 * Any Hana (or Hana-adapter) failure, in plain words, with the details Hana's support asks for: the error code, its
 * reason, the API request ID when there is one and the user's Support ID. A limit or an outage reads as "busy"; a limit
 * with a long wait (a key export's, identity tokens': name the call with `action`) says what it is and when to retry.
 */
export function ErrorNotice({ error, title, action, look }: { error: unknown; title?: string; action?: LimitedAction; look?: NoticeLook }) {
  const { supportId } = useHana();
  return <ErrorNoticeView info={describeError(error, action)} title={title} supportId={supportId} look={look} />;
}

/**
 * The hint without the title it starts with: from SDK 0.10.0 a "Not signed" with no reason reads "Not signed. Try
 * again.", which under the title "Not signed." would say it twice.
 */
export function withoutLead(hint: string, lead: string): string {
  return hint.startsWith(lead) && hint.length > lead.length ? hint.slice(lead.length).trimStart() : hint;
}

/** ErrorNotice without the Hana context: what it shows for a described error and a Support ID. */
export function ErrorNoticeView({ info, title, supportId, look }: { info: ErrorInfo; title?: string; supportId: string | null; look?: NoticeLook }) {
  if (info.limit)
    return (
      <Notice tone="warn" look={look}>
        <p>
          <strong>{title ?? LIMIT_TITLE}</strong> {info.limit}
        </p>
        <ErrorDetailsView info={info} supportId={supportId} look={look} />
      </Notice>
    );
  if (info.demoBusy)
    return (
      <BusyNotice look={look}>
        <ErrorDetailsView info={info} supportId={supportId} look={look} />
      </BusyNotice>
    );
  const lead = title ?? 'That didn’t work.';
  return (
    <Notice tone="error" look={look}>
      <p>
        <strong>{lead}</strong> {withoutLead(info.hint, lead)}
      </p>
      <ErrorDetailsView info={info} supportId={supportId} look={look} />
    </Notice>
  );
}

/** The code, reason, Hana's values (a cap refusal), request ID and a "Copy details for support" button, folded. */
export function ErrorDetails({ info }: { info: ErrorInfo }) {
  const { supportId } = useHana();
  return <ErrorDetailsView info={info} supportId={supportId} />;
}

export function ErrorDetailsView({ info, supportId, look }: { info: ErrorInfo; supportId: string | null; look?: NoticeLook }) {
  return (
    <Fold summary="Details">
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
            Journear’s value <code>{info.usd}</code> / cap <code>{info.capUsd}</code>
          </span>
        ) : null}
        {info.requestId ? (
          <span>
            Request ID <code>{info.requestId}</code>
          </span>
        ) : null}
        <CopyButton
          value={supportLine(info, supportId)}
          label="Copy details for support"
          className={look === 'journear' ? 'jp-btn jp-btn-secondary jp-btn-sm' : undefined}
        />
      </div>
    </Fold>
  );
}
