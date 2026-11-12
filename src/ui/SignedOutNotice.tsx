import { useHana } from '@hana-id/react';
import { useEffect, useState } from 'react';
import { disconnectHint } from '../hana/errors';
import { useHanaEvent } from '../hana/useHanaEvent';
import { JpAlert } from '../journear/Alert';
import { href } from '../route';

/**
 * Shown on every page after Hana signed this device out (the `disconnect` event with `reason: 'signed_out'`, SDK
 * 0.3.1), so the user hears about it even with no request in flight: the session can end while a tab just sits open
 * (Hana checks about once a minute). A `disconnect` without a reason shows nothing here (the status chip already says
 * "Signed out" or "Hana unavailable"). It goes away once the user signs in again.
 */
export function SignedOutNotice() {
  const { status } = useHana();
  const [hint, setHint] = useState<string | null>(null);
  useHanaEvent('disconnect', (event) => setHint(disconnectHint(event)));
  useEffect(() => {
    if (status === 'logging_in' || status === 'logged_in') setHint(null);
  }, [status]);
  return <SignedOutNoticeView hint={hint} />;
}

/**
 * SignedOutNotice without the Hana context: what it shows for a hint (nothing for null). It is Journear Passport's
 * message, so it is drawn as a Journear alert (src/journear/) in its own .jp-scope. No dismiss button: the user's way
 * out is to sign in again, and it goes away then.
 */
export function SignedOutNoticeView({ hint }: { hint: string | null }) {
  if (!hint) return null;
  return (
    <div className="jp-scope" role="status" style={{ marginBottom: 18 }}>
      <JpAlert tone="info" title="Signed out.">
        {hint} <a href={href('connect')}>Go to Connect</a>
      </JpAlert>
    </div>
  );
}
