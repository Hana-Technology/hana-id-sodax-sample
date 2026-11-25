// A stand-in for Sodax's swap widget: its wallet provider's config is fixed when the page loads (as in Sodax's own
// widget), and the per-partner settings arrive afterwards from the partner configuration service (as the widget
// fetches `{api}/swaps/widget/config/{appId}`). The only Journear Passport line is `<JournearPassport … />`.
import '../polyfills.ts';
import { Networks } from '@stellar/stellar-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChainKeys } from '@sodax/types';
import {
  SodaxWalletProvider,
  type SodaxWalletConfig,
  useXAccount,
  useXConnect,
  useXConnectors,
  useXSignMessage,
} from '@sodax/wallet-sdk-react';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { JournearPassport, type JournearPassportSetting } from '../journear/index.tsx';

// Journear Passport's environment, and the EVM chain its wallet offers (Base Sepolia: a test app signs only for test
// networks). Sodax's own wallet list is set up for Base mainnet, as the real widget is.
const HANA_ENVIRONMENT = import.meta.env.VITE_HANA_ENV ?? 'sandbox-dev';
const BASE_RPC = 'https://mainnet.base.org';
const BASE_SEPOLIA = { id: 84532, rpcUrl: 'https://sepolia.base.org' };
const appId = new URLSearchParams(location.search).get('appId') ?? 'demo-partner';

// Fixed when the page loads, before any partner setting is known.
const walletConfig: SodaxWalletConfig = {
  EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: BASE_RPC } } },
  STELLAR: {},
};

type PartnerConfig = { appId: string; feeBps: number; feeReceiver: string; journear?: JournearPassportSetting };

async function fetchPartnerConfig(id: string): Promise<PartnerConfig> {
  const r = await fetch(`/swaps/widget/config/${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(`partner settings: ${r.status}`);
  return r.json();
}

function Widget() {
  const [config, setConfig] = useState<PartnerConfig | undefined>();
  const [note, setNote] = useState<string>('');
  const load = useCallback(() => {
    fetchPartnerConfig(appId).then(setConfig, e => setNote(String(e)));
  }, []);
  useEffect(load, [load]);

  const evm = useXConnectors({ xChainType: 'EVM' });
  const stellar = useXConnectors({ xChainType: 'STELLAR' });
  const evmAccount = useXAccount({ xChainType: 'EVM' });
  const stellarAccount = useXAccount({ xChainType: 'STELLAR' });
  const { mutateAsync: connect } = useXConnect();
  const { mutateAsync: signMessage } = useXSignMessage();
  const ours = <T extends { name: string }>(list: readonly T[]) => list.find(c => c.name === 'Journear Passport');
  const run = (label: string, p: Promise<unknown>) =>
    p.then(
      () => setNote(`${label}: done`),
      (e: { code?: unknown; message?: string }) => setNote(`${label}: ${String(e?.code ?? '')} ${e?.message ?? e}`),
    );

  // The demo's own switch (the real one is in Sodax's portal): flips the setting, then reads the settings again.
  const toggle = async () => {
    await fetch('/__demo/switch', { method: 'POST' });
    load();
  };

  const on = config?.journear?.socialLogin === true;
  return (
    <main>
      <h1>Swap widget (stand-in)</h1>
      <p className="muted">
        Partner settings: {config ? `fee ${config.feeBps} bps, sign-in with Google ${on ? 'on' : 'off'}` : 'loading…'}{' '}
        <button type="button" onClick={toggle} disabled={!config}>
          Turn it {on ? 'off' : 'on'} (demo)
        </button>
      </p>
      <div className="lists">
        {(
          [
            ['EVM wallets', evm, evmAccount.address],
            ['Stellar wallets', stellar, stellarAccount.address],
          ] as const
        ).map(([title, list, address]) => (
          <section key={title}>
            <h2>{title}</h2>
            {list.length === 0 ? <p className="muted">(none found)</p> : null}
            {list.map(c => (
              <div key={c.id} className="wallet">
                {c.icon ? <img src={c.icon} width={20} height={20} alt="" /> : <span className="no-icon" />}
                {c.name}
              </div>
            ))}
            <p className="address">{address ? `Connected: ${address}` : ''}</p>
          </section>
        ))}
      </div>
      <p>
        <button type="button" disabled={!ours(evm)} onClick={() => run('Connect (EVM)', connect(ours(evm) as never))}>
          Connect Journear Passport (EVM)
        </button>{' '}
        <button
          type="button"
          disabled={!ours(stellar)}
          onClick={() => run('Connect (Stellar)', connect(ours(stellar) as never))}
        >
          Connect Journear Passport (Stellar)
        </button>{' '}
        <button
          type="button"
          disabled={!evmAccount.address}
          onClick={() => run('Sign', signMessage({ xChainType: 'EVM', message: 'Swap widget test message' }))}
        >
          Sign a message (EVM)
        </button>
      </p>
      <p className="muted">{note}</p>
      <JournearPassport
        setting={config?.journear}
        environment={HANA_ENVIRONMENT}
        evmChains={[BASE_SEPOLIA]}
        stellarNetworkPassphrase={Networks.TESTNET}
        onError={e => setNote(`Journear Passport couldn't start: ${String((e as Error)?.message ?? e)}`)}
      />
    </main>
  );
}

const queryClient = new QueryClient();
createRoot(document.getElementById('root') as HTMLElement).render(
  <QueryClientProvider client={queryClient}>
    <SodaxWalletProvider config={walletConfig}>
      <Widget />
    </SodaxWalletProvider>
  </QueryClientProvider>,
);
