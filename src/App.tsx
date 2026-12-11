import { useHana } from '@hana-id/react';
import type { HanaStatus } from '@hana-id/web';
import { Check } from '@phosphor-icons/react';
import { lazy, Suspense, type ComponentType } from 'react';
import { ConnectPage } from './pages/ConnectPage';
import { IdentityPage } from './pages/IdentityPage';
import { NearPage } from './pages/NearPage';
import { SignPage } from './pages/SignPage';
import { WalletPage } from './pages/WalletPage';
import { StatusChip, type ChipTone } from './journear/StatusChip';
import { useProgress } from './progress';
import { href, STEPS, useRoute, type StepId } from './route';
import { CopyButton } from './ui/CopyButton';
import { PageBoundary } from './ui/PageBoundary';
import { SignedOutNotice } from './ui/SignedOutNotice';
import { ThemeToggle } from './ui/ThemeToggle';

// The Sodax SDK is large (it covers every Sodax chain), so the pages that use it load on first visit, not with the app.
const SodaxPage = lazy(() => import('./pages/SodaxPage').then((m) => ({ default: m.SodaxPage })));
const BalancesPage = lazy(() => import('./pages/BalancesPage').then((m) => ({ default: m.BalancesPage })));

const PAGES: Record<StepId, ComponentType> = {
  connect: ConnectPage,
  wallet: WalletPage,
  sign: SignPage,
  identity: IdentityPage,
  near: NearPage,
  balances: BalancesPage,
  sodax: SodaxPage,
};

// The session chip in the top bar is Journear Passport's (src/journear/StatusChip.tsx); the rest of the bar is the partner's.
export const STATUS: Record<HanaStatus, { label: string; tone: ChipTone }> = {
  unlocking: { label: 'Starting Journear', tone: 'busy' },
  logged_out: { label: 'Signed out', tone: 'idle' },
  logging_in: { label: 'Signing in', tone: 'busy' },
  logged_in: { label: 'Signed in', tone: 'good' },
  error: { label: 'Journear unavailable', tone: 'bad' },
};

/**
 * The chip for a status. SDK 0.7.0: once Journear's window has closed and the wallet loads (`walletLoading`, the status
 * still `logging_in`), the app counts as signed in, still busy until the wallet is ready.
 */
export function statusChip(status: HanaStatus, walletLoading: boolean): { label: string; tone: ChipTone } {
  if (status === 'logging_in' && walletLoading) return { label: STATUS.logged_in.label, tone: 'busy' };
  return STATUS[status];
}

export function Header({ status, walletLoading = false }: { status: HanaStatus | null; walletLoading?: boolean }) {
  const s = status ? statusChip(status, walletLoading) : null;
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-name">
          <span>Journear Passport</span>
          <span>
            <span className="x">×</span>Sodax
          </span>
        </span>
        <span className="brand-sub">Integration sample: testnet, and a capped mainnet demo</span>
      </div>
      {s ? <StatusChip label={s.label} tone={s.tone} /> : null}
      <ThemeToggle />
    </header>
  );
}

/** Always shown, never dismissible: the mainnet pages move real funds with keys from a test network. */
export function DemoWarning() {
  return (
    <aside className="demo-warning" role="note" aria-label="Demo warning">
      <strong>Demo only.</strong> The Sodax pages use <strong>real mainnet funds</strong>, with keys made on a test network that can be
      reset without notice. Keep under $10, don't store funds here, and export your key from the Wallet page if you want to keep
      access.
    </aside>
  );
}

export function App() {
  const { status, supportId, walletLoading } = useHana();
  const route = useRoute();
  const { done } = useProgress();
  const Page = PAGES[route];

  return (
    <>
      <a className="visually-hidden" href="#main">
        Skip to content
      </a>
      <Header status={status} walletLoading={walletLoading} />
      <DemoWarning />
      <div className="layout">
        <nav className="rail" aria-label="Integration steps">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.id}>
                <a href={href(s.id)} aria-current={route === s.id ? 'page' : undefined}>
                  <span className="num">{i + 1}</span>
                  <span>{s.label}</span>
                  {done.has(s.id) ? (
                    <span className="done" title="Done">
                      <Check size={16} weight="bold" aria-label="done" />
                    </span>
                  ) : (
                    <span />
                  )}
                </a>
              </li>
            ))}
          </ol>
          <div className="rail-foot">
            {supportId ? (
              <>
                <p>Your Support ID</p>
                <p className="mono" style={{ color: 'var(--ink)', fontSize: 14 }}>
                  {supportId}
                </p>
                <CopyButton value={supportId} />
              </>
            ) : (
              <p>Keys come from the NEAR testnet MPC and are disposable. The mainnet demo pages hold real funds: keep under $10.</p>
            )}
          </div>
        </nav>
        <main id="main">
          <SignedOutNotice />
          <Suspense
            fallback={
              <div aria-label="Loading">
                <span className="skeleton" style={{ width: '40%', height: 28 }} />
                <span className="skeleton" style={{ width: '75%', marginTop: 16 }} />
              </div>
            }
          >
            <PageBoundary resetKey={route}>
              <Page />
            </PageBoundary>
          </Suspense>
        </main>
      </div>
    </>
  );
}
