import { useHana } from '@hana-id/react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { WalletAddresses } from './useBalances';

// Which addresses the balances and the swap page read: the signed-in user's Hana wallets, or, while signed out, any
// public address pair the visitor types in ("preview": read-only, nothing can be signed). The preview is UI only and
// lives in this tab's sessionStorage when the browser allows it.

export const isEvmAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v.trim());
export const isStellarAccount = (v: string) => /^G[A-Z2-7]{55}$/.test(v.trim());

const KEY = 'sample.previewAddresses';

function load(): WalletAddresses | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as WalletAddresses | null;
    return v && isEvmAddress(v.evm) && isStellarAccount(v.stellar) ? v : null;
  } catch {
    return null;
  }
}

interface PreviewState {
  preview: WalletAddresses | null;
  setPreview(v: WalletAddresses | null): void;
}

const PreviewContext = createContext<PreviewState>({ preview: null, setPreview: () => {} });

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [preview, set] = useState<WalletAddresses | null>(load);
  const setPreview = useCallback((v: WalletAddresses | null) => {
    set(v);
    try {
      if (v) sessionStorage.setItem(KEY, JSON.stringify(v));
      else sessionStorage.removeItem(KEY);
    } catch {
      // Storage blocked: the preview still works for this page view.
    }
  }, []);
  const value = useMemo(() => ({ preview, setPreview }), [preview, setPreview]);
  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}

export const usePreview = () => useContext(PreviewContext);

export type AddressMode = 'hana' | 'preview' | 'none';

/**
 * The addresses to show: Hana's while signed in, none while a signed-in user's wallet is still on its way (never a
 * preview typed earlier), else the preview pair, else none.
 */
export function useDemoAddresses(): { addresses: WalletAddresses | null; mode: AddressMode } {
  const { status, addresses, walletLoading } = useHana();
  const { preview } = usePreview();
  return useMemo(() => {
    if (status === 'logged_in' && addresses) return { addresses: { evm: addresses.evm, stellar: addresses.stellar }, mode: 'hana' as const };
    if (preview && !walletLoading) return { addresses: preview, mode: 'preview' as const };
    return { addresses: null, mode: 'none' as const };
  }, [status, addresses, walletLoading, preview]);
}
