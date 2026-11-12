import { href } from '../route';

export function SignInFirst({ what }: { what: string }) {
  return (
    <div className="empty">
      <h2>Sign in to {what}</h2>
      <p>This step uses the wallet Journear Passport creates for you. Signing in takes a few seconds and needs no extension or seed phrase.</p>
      <a className="btn btn-primary" href={href('connect')}>
        Go to Connect
      </a>
    </div>
  );
}
