// What feeds "What just happened" from outside the widget: the browser's own records, read without touching the
// add-on. `watchPage()` starts before anything else on the page (src/demo/main.tsx), so it sees every download.
// - Downloads: the Performance API's resource entries (buffered, so nothing before it started is missed). A file is
//   Journear Passport's when it is the SDK's code (its path has "@hana-id" in development, or the build's
//   "journear-passport-sdk" chunk) or when it comes from one of Journear Passport's web addresses (the hidden frame,
//   any request). The list of web addresses comes from the SDK's own environment list at build time (vite.config.ts).
// - The hidden frame: a MutationObserver, for iframes on Journear Passport's web addresses.
// - The EVM announcement: the page's own `eip6963:announceProvider` events.
// - The kit's lists and connections: `KitWatch`, a component inside the kit's provider.
import { useXAccount, useXConnection, useXConnectors } from '@sodax/wallet-sdk-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { log, short } from './log.ts';

const ORIGINS: readonly string[] = __JOURNEAR_ORIGINS__;
const NAME = 'Journear Passport';

export type Download = { url: string; kind: 'code' | 'frame' | 'request'; bytes: number; at: number };

const isSdkCode = (u: URL) => u.origin === location.origin && (u.pathname.includes('@hana-id') || u.pathname.includes('journear-passport-sdk'));
const displayUrl = (u: URL) => (u.origin === location.origin ? u.pathname : `${u.host}${u.pathname}`);

let downloads: Download[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(l => l());

/** Every file or request from Journear Passport this page made, as the browser recorded it. */
export const useJournearDownloads = (): readonly Download[] =>
  useSyncExternalStore(
    l => (listeners.add(l), () => listeners.delete(l)),
    () => downloads,
  );

/** How many resources the browser recorded for this page in all (to show the check looked at something). */
export const resourceCount = (): number => performance.getEntriesByType('resource').length;

let started = false;
export function watchPage(): void {
  if (started) return;
  started = true;

  // Downloads. A batch of SDK files is reported once it has gone quiet for a moment.
  let batch: Download[] = [];
  let batchTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const files = batch;
    batch = [];
    const kB = files.reduce((n, f) => n + f.bytes, 0) / 1024;
    const names = files.map(f => f.url.split('/').pop()).slice(0, 3).join(', ');
    log('journear', `Journear Passport's SDK downloaded on demand: ${kB.toFixed(0)} kB in ${files.length} file${files.length === 1 ? '' : 's'}`, {
      at: Math.min(...files.map(f => f.at)),
      detail: `${names}${files.length > 3 ? ', …' : ''} (all under “Show” above)${
        import.meta.env.DEV ? '\nDevelopment server: not minified, with its dependencies. The production build is smaller.' : ''
      }`,
    });
  };
  const seen = new Set<string>();
  const onEntry = (e: PerformanceResourceTiming) => {
    if (seen.has(e.name + e.startTime)) return;
    seen.add(e.name + e.startTime);
    let u: URL;
    try {
      u = new URL(e.name);
    } catch {
      return;
    }
    const code = isSdkCode(u);
    if (!code && !ORIGINS.includes(u.origin)) return;
    const d: Download = {
      url: displayUrl(u),
      kind: code ? 'code' : e.initiatorType === 'iframe' ? 'frame' : 'request',
      bytes: e.encodedBodySize || e.transferSize || 0,
      at: performance.timeOrigin + e.startTime,
    };
    downloads = [...downloads, d];
    notify();
    if (code) {
      batch.push(d);
      clearTimeout(batchTimer);
      batchTimer = setTimeout(flush, 400);
    }
  };
  if (typeof PerformanceObserver !== 'undefined') {
    new PerformanceObserver(list => list.getEntries().forEach(e => onEntry(e as PerformanceResourceTiming))).observe({
      type: 'resource',
      buffered: true,
    });
  }

  // The hidden frame.
  const isOurFrame = (n: Node): n is HTMLIFrameElement =>
    n instanceof HTMLIFrameElement && ORIGINS.some(o => n.src.startsWith(`${o}/`));
  new MutationObserver(records => {
    for (const r of records) {
      r.addedNodes.forEach(n => {
        if (isOurFrame(n)) log('journear', "Hidden frame added (on Journear Passport's own web address)", { detail: new URL(n.src).host });
      });
      r.removedNodes.forEach(n => {
        if (isOurFrame(n)) log('journear', 'Hidden frame removed', { detail: new URL(n.src).host });
      });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // The EVM announcement.
  const announced = new Set<string>();
  window.addEventListener('eip6963:announceProvider', e => {
    const info = (e as CustomEvent<{ info?: { uuid?: string; name?: string; rdns?: string } }>).detail?.info;
    if (info?.name !== NAME || !info.uuid || announced.has(info.uuid)) return;
    announced.add(info.uuid);
    const again = announced.size > 1 ? '\nIts SDK was already in this page: nothing downloaded again.' : '';
    log('journear', 'Journear Passport announced itself as an EVM wallet (EIP-6963)', {
      detail: `id ${short(info.uuid, 8, 4)} (new each time), rdns ${info.rdns ?? ''}${again}`,
    });
  });
}

/** Logs the kit's two lists and the connections as they change. Render once inside the kit's provider. */
export function KitWatch() {
  const evm = useXConnectors({ xChainType: 'EVM' }).filter(c => c.name === NAME).length;
  const stellar = useXConnectors({ xChainType: 'STELLAR' }).filter(c => c.name === NAME).length;
  useListChange(evm, 'EVM', 'announced, so the kit’s wagmi lists it');
  useListChange(stellar, 'Stellar', 'a Stellar Wallets Kit module');
  useConnectionChange('EVM');
  useConnectionChange('STELLAR');
  return null;
}

function useListChange(count: number, list: string, how: string) {
  const prev = useRef(0);
  useEffect(() => {
    const was = prev.current;
    prev.current = count;
    if (count === was) return;
    if (count > 1) log('kit', `Journear Passport is listed ${count} times in the kit's ${list} wallet list`, { tone: 'warn' });
    else if (count === 1) log('kit', `Journear Passport added to the kit's ${list} wallet list`, { detail: how, tone: 'good' });
    else log('kit', `Journear Passport removed from the kit's ${list} wallet list`);
  }, [count, list, how]);
}

function useConnectionChange(chain: 'EVM' | 'STELLAR') {
  const address = useXAccount({ xChainType: chain }).address;
  const connection = useXConnection({ xChainType: chain });
  const connectors = useXConnectors({ xChainType: chain });
  const id = connection?.xConnectorId;
  // A remembered connection to a wallet that isn't listed (yet) has no name in the list; ours is known by its id.
  const name = connectors.find(c => c.id === id)?.name ?? (id === 'journear-passport' ? NAME : 'a wallet');
  const label = chain === 'EVM' ? 'EVM' : 'Stellar';
  const prev = useRef<{ address?: string; name: string }>({ name });
  useEffect(() => {
    const was = prev.current;
    if (address && address !== was.address) {
      prev.current = { address, name };
      log('kit', `Connected (${label}) with ${name}`, { detail: address, tone: 'good' });
    } else if (!address && was.address) {
      prev.current = { name };
      log('kit', `Connection ended (${label}, ${was.name})`);
    }
  }, [address, name, label]);
}
