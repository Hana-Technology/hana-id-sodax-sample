// The demo page: three roles side by side (Sodax's portal, a partner's site with Sodax's widget, what just happened)
// and the code under them. Each partner's site is its own page load (`?partner=a` or `?partner=b`), as on the web.
import { useState } from 'react';
import { SwapWidget } from '../widget/SwapWidget.tsx';
import { CodePanel } from './CodePanel.tsx';
import { EventLog } from './EventLog.tsx';
import { KitWatch } from './observers.tsx';
import { Portal } from './Portal.tsx';

const PARTNERS = {
  a: { appId: 'partner-a', name: 'Partner A', tagline: 'Rewards for every trip you take' },
  b: { appId: 'partner-b', name: 'Partner B', tagline: 'Tickets and passes for live events' },
} as const;
type PartnerKey = keyof typeof PARTNERS;

export const currentPartnerKey = (): PartnerKey => (new URLSearchParams(location.search).get('partner') === 'b' ? 'b' : 'a');

function Role({ n, title, sub }: { n: number; title: string; sub: string }) {
  const id = `r${n}`;
  return (
    <div className="role-label">
      <span className="role-num">{n}</span>
      <div>
        <h2 id={id}>{title}</h2>
        <p>{sub}</p>
      </div>
    </div>
  );
}

export function DemoPage() {
  const key = currentPartnerKey();
  const partner = PARTNERS[key];
  const [reload, setReload] = useState(0);

  return (
    <div className={`page partner-${key}`}>
      <header className="top">
        <div className="top-text">
          <p className="eyebrow">Working demo</p>
          <h1>Journear Passport as one more wallet in Sodax's wallet kit</h1>
          <p className="lede">
            Sodax switches it on per partner. The wallet kit (<code>@sodax/wallet-sdk-react</code> 2.3.0) and Journear
            Passport are the real ones. Sodax's portal and swap widget are private, so this page uses stand-ins for
            both.
          </p>
        </div>
        <nav className="partner-pick" aria-label="Which partner's site">
          <span className="pick-label">Show the site of</span>
          <div className="seg">
            {(Object.keys(PARTNERS) as PartnerKey[]).map(k => (
              <a key={k} href={`?partner=${k}`} aria-current={k === key ? 'page' : undefined} className="seg-item">
                {PARTNERS[k].name}
              </a>
            ))}
          </div>
          <span className="pick-note">Each site is its own page: it reloads.</span>
        </nav>
      </header>

      <main className="roles">
        <section className="role role-portal" aria-labelledby="r1">
          <Role n={1} title="Sodax's portal (stand-in)" sub="Sodax turns social login on or off for each partner." />
          <Portal current={partner.appId} onChanged={id => id === partner.appId && setReload(r => r + 1)} />
        </section>

        <section className="role role-site" aria-labelledby="r2">
          <Role n={2} title="A partner's site" sub="It embeds Sodax's swap widget, which uses Sodax's wallet kit." />
          <div className="site" data-testid="partner-site">
            <div className="site-bar">
              <span className="site-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="site-url">{partner.name.toLowerCase().replace(' ', '-')}.example</span>
            </div>
            <div className="site-head">
              <span className="site-logo" aria-hidden="true">
                {partner.name.slice(-1)}
              </span>
              <span className="site-name">{partner.name}</span>
              <span className="site-nav" aria-hidden="true">
                <span>Home</span>
                <span>Account</span>
                <span className="on">Swap</span>
              </span>
            </div>
            <div className="site-body">
              <div className="site-copy">
                <h3>{partner.tagline}</h3>
                <p>Swap tokens here without leaving {partner.name}. The swap box is Sodax's widget.</p>
              </div>
              <div className="embed">
                <span className="embed-tag">Sodax's swap widget (stand-in)</span>
                <SwapWidget appId={partner.appId} partnerName={partner.name} reload={reload} />
              </div>
              <p className="embed-note">
                Everything inside the dashed box, the wallet included, comes from Sodax's widget. {partner.name}'s own
                page has no wallet code.
              </p>
            </div>
          </div>
        </section>

        <section className="role role-log" aria-labelledby="r3">
          <Role n={3} title="What just happened" sub="Live, from what the page really did." />
          <EventLog />
        </section>
      </main>

      <section className="role role-code" aria-labelledby="r4">
        <Role n={4} title="The code" sub="The real files this page runs, read in at build time." />
        <CodePanel />
      </section>

      <footer className="foot">
        <p>
          Test networks only for signing: Journear Passport's test app signs for Base Sepolia and Stellar testnet. The
          quote is Sodax's live mainnet quote, a read; nothing is swapped. Wallet names and icons are the ones the
          wallets give the kit.
        </p>
      </footer>
      <KitWatch />
    </div>
  );
}
