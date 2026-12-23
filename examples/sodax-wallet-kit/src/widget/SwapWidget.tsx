// A stand-in for Sodax's swap widget (the real one is private). As in Sodax's own widget, its wallet provider's
// config is fixed when the page loads, and the partner's settings arrive afterwards from the partner configuration
// service (`{api}/swaps/widget/config/{appId}`). The only Journear Passport line is `<JournearPassport … />`.
//
// Everything else here is what any dapp built on Sodax's wallet kit does: a "Connect wallet" button and picker
// (WalletPicker.tsx, the kit's own connect flow), a real quote from Sodax (quote.ts) and a signature from whichever
// wallet the user connected. The `log(…)` calls feed the demo page's "What just happened" panel.
import { Networks } from '@stellar/stellar-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChainKeys } from '@sodax/types';
import {
  SodaxWalletProvider,
  useConnectedChains,
  useXSignMessage,
  type SodaxWalletConfig,
} from '@sodax/wallet-sdk-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  JOURNEAR_PASSPORT_STELLAR_ID,
  JournearPassport,
  isJournearPassportConnector,
  type JournearPassportSetting,
  prepareJournearApproval,
  useJournearSignIn,
} from '../journear/index.tsx';
import { log, short, truncateKey } from '../demo/log.ts';
import { PAIR, getQuote, quoteMessage, type Quote } from './quote.ts';
import { setJournearShown } from './shown.ts';
import { CHAIN_NAME, journearChains, testnetSlots } from './testnets.ts';
import { TestSends } from './TestSends.tsx';
import { ConnectButton, useJournearComing, WalletPicker } from './WalletPicker.tsx';

// Journear Passport's environment, and the EVM chain its wallet offers (Base Sepolia: a test app signs only for test
// networks). Sodax's own wallet list is set up for Base mainnet, as the real widget is.
const HANA_ENVIRONMENT = import.meta.env.VITE_HANA_ENV ?? 'sandbox-dev';
const BASE_SEPOLIA = { id: 84532, rpcUrl: 'https://sepolia.base.org' };

// Fixed when the page loads, before any partner setting is known. Solana devnet and Sui testnet only where
// `.env.local` turns them on (testnets.ts).
const walletConfig: SodaxWalletConfig = {
  EVM: { chains: { [ChainKeys.BASE_MAINNET]: { rpcUrl: 'https://mainnet.base.org' } } },
  STELLAR: {},
  ...testnetSlots,
};
const queryClient = new QueryClient();

/** The widget's providers: Sodax's wallet kit, set up once, as the real widget does. */
export function WidgetProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <SodaxWalletProvider config={walletConfig}>{children}</SodaxWalletProvider>
    </QueryClientProvider>
  );
}

type PartnerConfig = { appId: string; feeBps: number; feeReceiver: string; journear?: JournearPassportSetting };

const isJournear = (signer: { connectorId: string }): boolean =>
  signer.connectorId === JOURNEAR_PASSPORT_STELLAR_ID || isJournearPassportConnector({ id: signer.connectorId });

/**
 * What the widget says when a signature fails: Journear Passport's own sentence when the page has lost its link to it
 * and the signer is Journear Passport (the error itself then says only "The Journear Passport vault is disconnected"),
 * else the error's message.
 */
export function signFailureText(error: unknown, signer: { connectorId: string }, journearLost: string): string {
  if (journearLost && isJournear(signer)) return journearLost;
  return String((error as Error)?.message ?? error);
}

async function fetchPartnerConfig(appId: string): Promise<PartnerConfig> {
  const r = await fetch(`/swaps/widget/config/${encodeURIComponent(appId)}`);
  if (!r.ok) throw new Error(`The partner's settings didn't load (${r.status})`);
  return r.json();
}

export function SwapWidget({ appId, partnerName, reload }: { appId: string; partnerName: string; reload: number }) {
  const [config, setConfig] = useState<PartnerConfig | undefined>();
  const [problem, setProblem] = useState('');
  // Journear Passport's sentence after the page lost its link to it, for the wallet of this key (a new key is a new
  // wallet, with a working link).
  const journearKey = config?.journear?.socialLogin ? config.journear.publishableKey : undefined;
  const [lost, setLost] = useState<{ key: string | undefined; message: string } | undefined>();
  const journearLost = lost && lost.key === journearKey ? lost.message : '';

  useEffect(() => {
    let live = true;
    fetchPartnerConfig(appId).then(
      c => {
        if (!live) return;
        const wasOn = config?.journear?.socialLogin === true;
        setConfig(c);
        setJournearShown(c.journear?.socialLogin === true);
        const j = c.journear;
        log('widget', `Read ${partnerName}'s settings`, {
          detail: `socialLogin: ${j?.socialLogin ?? '(missing)'}\npublishableKey: "${truncateKey(j?.publishableKey ?? '')}"`,
        });
        if (!j?.socialLogin)
          log(
            'widget',
            wasOn
              ? 'The switch is off: the add-on turns the wallet off, and the widget hides it from its EVM list'
              : 'The switch is off: nothing from Journear Passport is loaded',
          );
      },
      e => live && setProblem(String((e as Error).message ?? e)),
    );
    return () => {
      live = false;
    };
    // `config` is read only to word the log line; the settings are read again on a new partner or a portal change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appId, partnerName, reload]);

  return (
    <div className="widget">
      <div className="w-head">
        <span className="w-title">Swap</span>
        <ConnectButton />
      </div>
      <QuoteAndSign partnerName={partnerName} journearLost={journearLost} />
      {problem ? <p className="w-problem">{problem}</p> : null}
      {journearLost ? <p className="w-problem">{journearLost}</p> : null}
      <TestSends />
      <WalletPicker />
      {/* journear-usage:start */}
      <JournearPassport
        setting={config?.journear}
        environment={HANA_ENVIRONMENT}
        evmChains={[BASE_SEPOLIA]}
        stellarNetworkPassphrase={Networks.TESTNET}
        chains={journearChains}
        onError={e => {
          setJournearShown(false);
          setProblem(`Journear Passport couldn't start: ${String((e as Error)?.message ?? e)}`);
        }}
        onConnectionLost={message => {
          setLost({ key: journearKey, message });
          log('widget', 'Journear Passport lost its link to this page', { detail: message, tone: 'warn' });
        }}
        onRememberedConnectionEnded={() =>
          log('kit', 'Social login is off for this partner: a remembered Journear Passport connection was cleared')
        }
      />
      {/* journear-usage:end */}
    </div>
  );
}

type ConnectedChain = ReturnType<typeof useConnectedChains>['chains'][number];

export function QuoteAndSign({ partnerName, journearLost }: { partnerName: string; journearLost: string }) {
  const [amount, setAmount] = useState('10');
  const [quote, setQuote] = useState<Quote | undefined>();
  const [quoteNote, setQuoteNote] = useState('Asking Sodax for a quote…');
  const [signature, setSignature] = useState<{ value: string; by: string } | undefined>();
  const [signNote, setSignNote] = useState('');
  const { chains } = useConnectedChains({ order: ['EVM', 'STELLAR'] });
  const { mutateAsync: signMessage, isPending } = useXSignMessage();
  const signer = chains[0];
  const coming = useJournearComing();
  const { signedIn } = useJournearSignIn();

  useEffect(() => {
    let live = true;
    setQuoteNote('Asking Sodax for a quote…');
    const t = setTimeout(() => {
      getQuote(amount).then(
        q => {
          if (!live) return;
          setQuote(q);
          setQuoteNote('');
          setSignature(undefined);
          log('widget', 'Quote from Sodax', {
            detail: `${q.amountIn} ${PAIR.from.symbol} (${PAIR.from.chain}) → about ${q.amountOut} ${PAIR.to.symbol} (${PAIR.to.chain})`,
          });
        },
        e => {
          if (!live) return;
          setQuote(undefined);
          setQuoteNote(`No quote: ${String((e as Error).message ?? e)}`);
        },
      );
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [amount]);

  // A press while Journear Passport's wallet is still on its way: its window opens in that click, and the signature
  // follows as soon as the kit is connected.
  const [queued, setQueued] = useState<{ quote: Quote; window: { cancel(): void } } | undefined>();
  const queue = useRef(queued);
  queue.current = queued;
  useEffect(() => {
    if (!queued || (!signer && coming)) return;
    setQueued(undefined);
    if (signer && isJournear(signer)) return void sign(signer, queued.quote).finally(queued.window.cancel);
    // The sign-in ended without a wallet, the kit gave up its attempt, or another wallet came first.
    queued.window.cancel();
    if (signedIn || signer) setSignNote('That didn’t go through. Press Sign to confirm again.');
    // `sign` reads nothing else that changes meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, signer, coming]);
  useEffect(() => () => queue.current?.window.cancel(), []);

  const press = () => {
    if (!quote || quoteNote) return; // a new amount's quote is on its way: never sign the old one
    setSignNote('');
    if (signer) void sign(signer, quote);
    else setQueued({ quote, window: prepareJournearApproval() });
  };

  const sign = async (signer: ConnectedChain, quote: Quote) => {
    setSignNote('');
    const by = `${signer.connectorName ?? 'the wallet'} (${CHAIN_NAME[signer.chainType] ?? signer.chainType})`;
    try {
      const value = await signMessage({ xChainType: signer.chainType, message: quoteMessage(partnerName, quote) });
      setSignature({ value: String(value), by });
      log('widget', `Signed by ${by}`, { detail: short(String(value), 10, 8), tone: 'good' });
    } catch (e) {
      const message = signFailureText(e, signer, journearLost);
      setSignNote(message);
      log('widget', `No signature from ${by}`, { detail: message, tone: 'warn' });
    }
  };

  return (
    <>
      <div className="w-field">
        <label htmlFor="w-amount">You pay</label>
        <div className="w-amount">
          <input
            id="w-amount"
            inputMode="decimal"
            value={amount}
            disabled={isPending || !!queued}
            onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))}
            aria-describedby="w-from"
          />
          <span id="w-from" className="w-token">
            {PAIR.from.symbol} <small>on {PAIR.from.chain}</small>
          </span>
        </div>
      </div>
      <div className="w-field">
        <span className="w-label">You get about</span>
        <div className="w-amount w-amount-out">
          <output aria-live="polite">{quote ? quote.amountOut : '—'}</output>
          <span className="w-token">
            {PAIR.to.symbol} <small>on {PAIR.to.chain}</small>
          </span>
        </div>
        <p className="w-quote-note">
          {quoteNote ||
            (quote ? `Quote from Sodax at ${new Date(quote.at).toLocaleTimeString()}, live mainnet prices.` : '')}
        </p>
      </div>
      {signer || coming ? (
        <button type="button" className="w-btn w-btn-primary w-wide" disabled={!quote || !!quoteNote || isPending || !!queued} onClick={press}>
          {isPending || queued ? 'Waiting for the signature…' : 'Sign to confirm'}
        </button>
      ) : (
        <p className="w-hint">Connect a wallet to sign this quote.</p>
      )}
      <p className="w-small">This demo stops at a signature: it moves no funds and sends no swap.</p>
      {signature ? (
        <p className="w-signed">
          Signed by {signature.by}: <code>{short(signature.value, 10, 8)}</code>
        </p>
      ) : null}
      {signNote ? <p className="w-problem">{signNote}</p> : null}
    </>
  );
}
