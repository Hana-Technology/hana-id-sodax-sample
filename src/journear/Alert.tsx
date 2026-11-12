import type { ReactNode } from 'react';
import { CheckCircleIcon, ErrorIcon, InfoIcon, WarnIcon } from './icons';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const ICONS = { info: InfoIcon, success: CheckCircleIcon, warning: WarnIcon, danger: ErrorIcon } as const;

/**
 * An inline alert in the Journear Passport style (.jp-alert): for Journear's own messages only, inside a .jp-scope.
 * Never floating, and with no dismiss button: each one here goes away when its state changes. Danger alerts are alerts
 * (role="alert"); the rest are announced by whatever wraps them.
 */
export function JpAlert({ tone, title, children }: { tone: AlertTone; title?: ReactNode; children?: ReactNode }) {
  const Icon = ICONS[tone];
  return (
    <div className={`jp-alert jp-alert-${tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <Icon />
      <div className="body">
        {title ? <b>{title}</b> : null}
        {children}
      </div>
    </div>
  );
}
