// Whether the stand-in widget shows Journear Passport in its EVM wallet list. wagmi keeps the wallet's one connector
// after the partner's switch turns off (the SDK's EIP-6963 entry lives for the page; connecting through it then fails
// with "Journear Passport is turned off on this page."), so the widget leaves it out of the list it draws while the
// switch is off, or the wallet couldn't start. In Sodax's kit this filter belongs where it renders its EVM wallet list.
import { useSyncExternalStore } from 'react';
import { isJournearPassportConnector } from '../journear/index.tsx';

let shown = false;
const listeners = new Set<() => void>();

export function setJournearShown(value: boolean): void {
  if (shown === value) return;
  shown = value;
  for (const l of listeners) l();
}

export const useJournearShown = (): boolean =>
  useSyncExternalStore(
    l => (listeners.add(l), () => listeners.delete(l)),
    () => shown,
  );

/** The EVM wallets to show: the kit's list, without Journear Passport's connector unless it is shown. */
export const shownWallets = <T extends { id: string }>(list: readonly T[], show: boolean): T[] =>
  show ? [...list] : list.filter(c => !isJournearPassportConnector(c));
