import { useHana } from '@hana-id/react';
import { href } from '../route';

export function SignInFirst({ what }: { what: string }) {
  const { walletLoading } = useHana();
  // Signed in already, the wallet a few seconds behind: this page fills in by itself.
  if (walletLoading) return <WalletComing />;
  return (
    <div className="empty">
      <h2>Sign in to {what}</h2>
      <a className="btn btn-primary" href={href('connect')}>
        Go to Connect
      </a>
    </div>
  );
}

/** Where the wallet's own content goes in a moment. */
export function WalletComing() {
  return (
    <div role="status">
      <span className="visually-hidden">Still loading</span>
      <span className="skeleton" style={{ width: '45%' }} />
      <span className="skeleton" style={{ width: '70%', marginTop: 10 }} />
      <span className="skeleton" style={{ width: '60%', marginTop: 10 }} />
    </div>
  );
}
