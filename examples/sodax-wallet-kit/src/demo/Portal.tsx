// A stand-in for Sodax's partner portal (the real one is private): one switch per partner. Flipping it changes the
// setting the stand-in configuration service returns to this browser (server/stand-in.ts, `POST /__demo/switch`).
import { useCallback, useEffect, useState } from 'react';
import { log, truncateKey } from './log.ts';

export type PortalPartner = { appId: string; name: string; socialLogin: boolean; publishableKey: string };

export function Portal({ current, onChanged }: { current: string; onChanged: (appId: string) => void }) {
  const [partners, setPartners] = useState<PortalPartner[] | undefined>();
  // One flip at a time: each answer rewrites the browser's whole set of switches, so two at once could lose one.
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (): Promise<PortalPartner[] | undefined> => {
    const r = await fetch('/__demo/partners');
    if (!r.ok) return undefined;
    const list = (await r.json()) as PortalPartner[];
    setPartners(list);
    return list;
  }, []);
  useEffect(() => void load().catch(() => undefined), [load]);

  const flip = async (p: PortalPartner) => {
    setBusy(true);
    const on = !p.socialLogin;
    try {
      const r = await fetch(`/__demo/switch?appId=${encodeURIComponent(p.appId)}&on=${on}`, { method: 'POST' });
      if (!r.ok) {
        log('portal', `${p.name}: the switch didn't change. The portal said no (${r.status}).`, { tone: 'warn' });
        return;
      }
      // Read the switches back: they live in a cookie, which a browser can refuse to keep.
      const now = (await load())?.find(x => x.appId === p.appId)?.socialLogin;
      if (now !== on) {
        log('portal', `${p.name}: this browser didn't keep the change. Check that cookies are allowed for this page.`, {
          tone: 'warn',
        });
        return;
      }
      log('portal', `${p.name}: social login (Journear Passport) turned ${on ? 'on' : 'off'}`);
      onChanged(p.appId);
    } catch {
      log('portal', `${p.name}: the switch didn't change. The portal didn't answer.`, { tone: 'warn' });
    } finally {
      setBusy(false);
    }
  };

  const sameKey = partners && new Set(partners.map(p => p.publishableKey)).size === 1;
  return (
    <div className="portal">
      <div className="portal-bar">
        <span className="portal-brand">Partner portal</span>
        <span className="badge">Stand-in</span>
      </div>
      <div className="portal-body">
        <h3 className="portal-h">Partners</h3>
        {partners === undefined ? <p className="muted">Loading…</p> : null}
        <ul className="portal-list">
          {partners?.map(p => {
            const id = `switch-${p.appId}`;
            return (
              <li key={p.appId} className={p.appId === current ? 'portal-row is-current' : 'portal-row'}>
                <div className="portal-row-head">
                  <strong>{p.name}</strong>
                  {p.appId === current ? <span className="here">site shown</span> : null}
                </div>
                <div className="portal-key">
                  Publishable key <code>{truncateKey(p.publishableKey)}</code>
                </div>
                <div className="portal-setting">
                  <label htmlFor={id}>Social login (Journear Passport)</label>
                  <button
                    id={id}
                    type="button"
                    role="switch"
                    aria-checked={p.socialLogin}
                    className="switch"
                    disabled={busy}
                    onClick={() => void flip(p)}
                  >
                    <span className="switch-knob" />
                    <span className="switch-text">{p.socialLogin ? 'On' : 'Off'}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="portal-small">
          A stand-in for Sodax's portal, which is private. The switch changes the setting Sodax's widget reads for that
          partner. Here the widget reads it again at once; a real one reads it when the page loads. In the real portal,
          turning a partner off would also pause its sign-ins on Journear Passport's side. Your switches are kept in this
          browser only: flipping one changes nothing for anyone else.
          {sameKey ? ' Both partners use the same test key here.' : ''}
        </p>
      </div>
    </div>
  );
}
