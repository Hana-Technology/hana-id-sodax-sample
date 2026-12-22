import { href } from '../route';

export function SignInFirst({ what }: { what: string }) {
  return (
    <div className="empty">
      <h2>Sign in to {what}</h2>
      <a className="btn btn-primary" href={href('connect')}>
        Go to Connect
      </a>
    </div>
  );
}
