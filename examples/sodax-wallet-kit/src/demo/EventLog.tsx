// "What just happened": the log (src/demo/log.ts) and a standing check of everything this page fetched from Journear
// Passport (src/demo/observers.tsx).
import { useEffect, useRef, useState } from 'react';
import { clearLog, useLog, type Actor } from './log.ts';
import { resourceCount, useJournearDownloads } from './observers.tsx';

const ACTOR: Record<Actor, string> = {
  portal: 'Portal',
  widget: 'Widget',
  kit: "Sodax's kit",
  journear: 'Journear Passport',
  browser: 'Browser',
};

const time = (t: number) => {
  const d = new Date(t);
  return `${d.toLocaleTimeString('en-GB', { hour12: false })}.${String(d.getMilliseconds()).padStart(3, '0').slice(0, 1)}`;
};

function DownloadCheck() {
  const downloads = useJournearDownloads();
  const [open, setOpen] = useState(false);
  const [total, setTotal] = useState(resourceCount());
  useEffect(() => {
    const t = setInterval(() => setTotal(resourceCount()), 1000);
    return () => clearInterval(t);
  }, []);
  const code = downloads.filter(d => d.kind === 'code');
  const other = downloads.filter(d => d.kind !== 'code');
  const kB = code.reduce((n, d) => n + d.bytes, 0) / 1024;
  const none = downloads.length === 0;
  return (
    <div className={none ? 'check check-none' : 'check'} data-testid="journear-check">
      <div className="check-head">
        <span className="check-title">From Journear Passport on this page</span>
        {none ? null : (
          <button type="button" className="linkish" onClick={() => setOpen(o => !o)} aria-expanded={open}>
            {open ? 'Hide' : 'Show'}
          </button>
        )}
      </div>
      <p className="check-line">
        {none ? (
          <>
            <strong>Nothing downloaded, no requests</strong> (checked {total} files this page loaded)
          </>
        ) : (
          <>
            <strong>
              {code.length} SDK file{code.length === 1 ? '' : 's'} ({kB.toFixed(0)} kB)
            </strong>
            {other.length ? `, ${other.length} request${other.length === 1 ? '' : 's'} to its web addresses` : ''}
          </>
        )}
      </p>
      {open ? (
        <ul className="check-list">
          {downloads.map((d, i) => (
            <li key={i}>
              <span className="check-kind">{d.kind === 'code' ? 'code' : d.kind === 'frame' ? 'frame' : 'request'}</span>
              <code>{d.url}</code>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function EventLog() {
  const entries = useLog();
  const end = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = end.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);
  return (
    <div className="eventlog">
      <DownloadCheck />
      <div className="log-head">
        <span>Events, oldest first</span>
        <button type="button" className="linkish" onClick={clearLog}>
          Clear
        </button>
      </div>
      <ol className="log" ref={end} aria-live="polite" data-testid="event-log">
        {entries.length === 0 ? <li className="log-empty">Nothing yet.</li> : null}
        {entries.map(e => (
          <li key={e.id} className={`log-item actor-${e.actor}${e.tone ? ` tone-${e.tone}` : ''}`}>
            <span className="log-time">{time(e.at)}</span>
            <span className="log-actor">{ACTOR[e.actor]}</span>
            <span className="log-text">{e.text}</span>
            {e.detail ? <pre className="log-detail">{e.detail}</pre> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
