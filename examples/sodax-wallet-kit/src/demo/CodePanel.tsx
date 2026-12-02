// "The code": the real files, imported as text at build time (`?raw`), so what the panel shows is what runs.
import { useRef, useState } from 'react';
import addonSource from '../journear/index.tsx?raw';
import widgetSource from '../widget/SwapWidget.tsx?raw';
import { excerpt, highlightLines } from './highlight.tsx';

const patches = import.meta.glob<string>('../../patches/*.patch', { query: '?raw', import: 'default', eager: true });
const FORK_BRANCH = 'https://github.com/Hana-Technology/sodax-sdks/tree/feat/stellar-wallet-modules';

type Note = { find: string; text: string };

const ADDON_NOTES: Note[] = [
  {
    find: 'export const isJournearPassportConnector',
    text: "While the switch is off, the kit leaves this connector out of the EVM list it shows (wagmi keeps it; it refuses until the wallet is on again).",
  },
  { find: "import('@hana-id/web')", text: "Journear Passport's SDK is loaded here and nowhere else, and only while the partner's switch is on." },
  {
    find: 'const client = createHana({',
    text: "The wallet, made with the partner's key. On EVM it announces itself (EIP-6963), one entry per page, and the kit's wagmi lists it once.",
  },
  { find: 'void removeStellarWalletModules([', text: 'Off: out of the Stellar list; a Stellar connection to it ends.' },
  { find: 'wallet.client.destroy()', text: 'An EVM connection to it ends and its hidden frame goes.' },
  { find: 'addStellarWalletModules([wallet', text: "On Stellar it joins the kit's list (the proposed Stellar change, tab 4)." },
  { find: 'stopped = true;', text: 'The switch turned off, or the widget closed: the wallet leaves.' },
  {
    find: 'Clears it at once',
    text: 'Switch off on a later visit: a Stellar connection the kit still remembers is forgotten, without loading the SDK.',
  },
];

const WIDGET_NOTES: Note[] = [
  { find: 'setting={', text: "The partner's two new fields from its settings, socialLogin and publishableKey. While they load, nothing loads." },
  { find: 'environment={', text: "Journear Passport's test environment." },
  { find: 'evmChains={', text: 'The EVM network the wallet signs for (Base Sepolia, a test network).' },
  { find: 'onRememberedConnectionEnded=', text: 'Optional: told when a connection remembered from an earlier visit was cleared.' },
];

function Code({ code, firstLine = 1, notes, label }: { code: string; firstLine?: number; notes: Note[]; label: string }) {
  const raw = code.split('\n');
  const lines = highlightLines(code);
  const pre = useRef<HTMLPreElement>(null);
  const show = (index: number) => {
    const el = pre.current;
    const line = el?.querySelectorAll<HTMLElement>('.line')[index];
    if (el && line) el.scrollTo({ top: line.offsetTop - el.clientHeight / 3, behavior: 'smooth' });
  };
  const at = (find: string) => raw.findIndex(l => l.includes(find));
  const marks = new Map<number, number>();
  notes.forEach((n, i) => {
    const i0 = at(n.find);
    if (i0 >= 0) marks.set(i0, i + 1);
  });
  return (
    <div className="code-wrap">
      <ol className="code-notes">
        {notes.map((n, i) => (
          <li key={n.find}>
            <button type="button" onClick={() => show(at(n.find))} title="Show this line">
              <span className="note-num">{i + 1}</span>
              <span>{n.text}</span>
            </button>
          </li>
        ))}
      </ol>
      <pre className="code" aria-label={label} tabIndex={0} ref={pre}>
        <code>
          {lines.map((parts, i) => {
            const mark = marks.get(i);
            return (
              <span key={i} className={mark ? 'line line-mark' : 'line'}>
                <span className="ln" aria-hidden="true">
                  {firstLine + i}
                </span>
                <span className="lm" aria-hidden="true">
                  {mark ? <span className="note-num">{mark}</span> : null}
                </span>
                <span className="lc">{parts.length ? parts : ' '}</span>
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

const TABS = [
  { id: 'addon', label: 'What Sodax adds to its kit' },
  { id: 'widget', label: "What Sodax's widget writes" },
  { id: 'partner', label: 'What a partner does' },
  { id: 'stellar', label: "The change to Sodax's kit for Stellar" },
] as const;

export function CodePanel() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('addon');
  const usage = excerpt(widgetSource, 'journear-usage');
  const addonLines = addonSource.trimEnd().split('\n').length;
  return (
    <div className="codepanel">
      <div className="tabs" role="tablist" aria-label="The code">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            className="tab"
            onClick={() => setTab(t.id)}
          >
            <span className="tab-num">{i + 1}</span>
            {t.label}
          </button>
        ))}
      </div>
      <div className="tabpanel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'addon' ? (
          <>
            <p className="tab-intro">
              One new file in Sodax's wallet kit, <code>@sodax/wallet-sdk-react/journear</code>, like its existing Privy
              add-on: {addonLines} lines, shown here exactly as this page runs it (<code>src/journear/index.tsx</code>).
            </p>
            <Code code={addonSource} notes={ADDON_NOTES} label="src/journear/index.tsx" />
          </>
        ) : null}
        {tab === 'widget' ? (
          <>
            <p className="tab-intro">
              One element, placed once inside the kit's provider (<code>src/widget/SwapWidget.tsx</code>, lines{' '}
              {usage.firstLine}–{usage.firstLine + usage.code.split('\n').length - 1}). The one other thing: where the
              widget draws its EVM wallet list, it leaves Journear Passport out while the switch is off, with the
              add-on's <code>isJournearPassportConnector</code> (<code>src/widget/shown.ts</code>).
            </p>
            <Code code={usage.code} firstLine={usage.firstLine} notes={WIDGET_NOTES} label="The widget's JournearPassport line" />
          </>
        ) : null}
        {tab === 'partner' ? (
          <div className="prose">
            <p className="big">
              <strong>No code.</strong> A partner turns on “Social login (Journear Passport)” in Sodax's portal, and the
              widget on their site offers it from the next page load.
            </p>
            <h4>What their site needs</h4>
            <ul>
              <li>
                <strong>Its web address registered</strong> for the partner's Journear Passport app. Sodax's server registers
                it with Journear Passport. If the widget sits in an iframe, the partner's own page addresses are
                registered too.
              </li>
              <li>
                <strong>Popups allowed.</strong> Sign-in and each approval open a small Journear Passport window from the
                user's click. An iframe around the widget needs <code>allow-popups</code>.
              </li>
              <li>
                <strong>Journear Passport's hidden frame allowed</strong>, if the site sets a Content Security Policy
                (<code>frame-src</code>).
              </li>
            </ul>
            <h4>What their users see</h4>
            <p>One more wallet in the list. They sign in with Google or email: no extension, no recovery phrase.</p>
          </div>
        ) : null}
        {tab === 'stellar' ? (
          <div className="prose">
            <p>
              Sodax's kit 2.3.0 builds its Stellar wallet list once, with its built-in wallets, when the page starts. A
              wallet that arrives later (after the partner's settings) has no way in. The proposed change adds:
            </p>
            <ul>
              <li>
                <code>config.STELLAR.modules</code>: extra Stellar wallets at start;
              </li>
              <li>
                <code>addStellarWalletModules</code> and <code>removeStellarWalletModules</code>: add or remove one
                later;
              </li>
              <li>the wallet's own error, as the error's cause, when a Stellar signature fails;</li>
              <li>
                Disconnect tells the wallet: it calls the wallet's own <code>disconnect()</code> (Journear Passport
                signs the user out), waiting at most one second.
              </li>
            </ul>
            <p>
              The source change:{' '}
              <a href={FORK_BRANCH} target="_blank" rel="noreferrer">
                Hana-Technology/sodax-sdks, branch feat/stellar-wallet-modules
              </a>{' '}
              (a fork of Sodax's repository). It is a proposal: not in a Sodax release yet.
            </p>
            <p>This page applies the same change to the published 2.3.0 packages when it installs (patch-package):</p>
            {Object.entries(patches).map(([path, text]) => (
              <details key={path} className="patch">
                <summary>
                  <code>patches/{path.split('/').pop()}</code> <span className="muted">({text.split('\n').length} lines)</span>
                </summary>
                <pre className="code code-plain">
                  <code>{text}</code>
                </pre>
              </details>
            ))}
            <p className="muted">
              EVM needs no new API in Sodax's kit. Where the kit draws its EVM wallet list, it leaves Journear Passport
              out while the partner's switch is off (tab 1, note 1). Disconnect on EVM already reaches the wallet
              (through wagmi), and Journear Passport signs the user out.
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
