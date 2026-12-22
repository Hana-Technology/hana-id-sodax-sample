// The Sodax page rendered whole (server render: no effects, so no requests), with Journear's demo, the USDT gate and the
// tracker set by the test. It checks the form the user sees with the USDT gate open and shut, and the steps' lines on a
// chain Journear's demo doesn't sign on.
import type { MainnetDemo } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoView } from '../src/sodax/mainnetDemo';
import type { Tracking } from '../src/swap/tracker';

const state = vi.hoisted(() => ({
  view: { demo: null, known: false } as DemoView,
  gateOpen: false,
  tracking: null as Tracking | null,
  /** Which of the page's actions are in flight (Journear's window open): 'approve', 'send'. */
  running: [] as string[],
  /** The page's useAction calls in this render, in order: prepare, approve, send (counted from the tracker call). */
  actionCalls: 0,
}));

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

vi.mock('@hana-id/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@hana-id/react')>()),
  useMainnetDemo: () => state.view,
}));

vi.mock('../src/sodax/mainnetDemo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/sodax/mainnetDemo')>()),
  usdtBridgeOpen: () => state.gateOpen,
}));

vi.mock('../src/ui/useAction', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/ui/useAction')>();
  const names = ['prepare', 'approve', 'send'];
  return {
    ...real,
    useAction: <T>() => {
      const action = real.useAction<T>();
      const name = names[state.actionCalls++];
      return name && state.running.includes(name) ? { ...action, running: true } : action;
    },
  };
});

vi.mock('../src/swap/useSwapTracker', () => ({
  // Called once per render of the page, before its actions: restart their count.
  useSwapTracker: () => {
    state.actionCalls = 0;
    return { tracking: state.tracking, start: () => {}, reset: () => {}, keepWatching: () => {}, baselineOf: () => undefined };
  },
}));

const { HanaProvider } = await import('@hana-id/react');
const { SodaxPage } = await import('../src/pages/SodaxPage');
const { SigningError } = await import('../src/ui/MainnetNotices');
const { ProviderRpcError } = await import('@hana-id/web');

const render = (start: { from: string; to: string }) =>
  renderToStaticMarkup(createElement(HanaProvider, { config: { publishableKey: 'pk_test_example', environment: 'sandbox-dev' } }, createElement(SodaxPage, { start })));

/** The options of one select, by id, and which one is selected. */
function select(html: string, id: string): { options: string[]; selected: string | null } {
  const body = html.match(new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`, 's'))?.[1];
  if (body === undefined) throw new Error(`no select #${id}`);
  const options = [...body.matchAll(/<option value="([^"]+)"/g)].map((o) => o[1] ?? '');
  const selected = body.match(/<option value="([^"]+)"[^>]*selected=""/)?.[1] ?? null;
  return { options, selected };
}

const demo = (evmChains: number[]) =>
  ({ evmChains, stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015', txCapUsd: '9.99', txCapUsdMicros: '9990000', pricesReviewedAt: '2026-12-14', pricesValidUntilMs: 0, prices: null }) as unknown as MainnetDemo;

const TRACKING: Tracking = {
  flow: 'bridge',
  srcTxHash: `0x${'ab'.repeat(32)}`,
  startedAt: 0,
  submit: { status: 'running' },
  progress: null,
  deliveryTxHash: null,
  baseline: undefined,
  received: null,
  phase: 'watching',
};

const USDT_PAIR = { from: 'base:USDT', to: 'arbitrum:USDT' };
const NOT_OFFERED = 'This pair isn’t available right now. Pick another.';

beforeEach(() => {
  state.view = { demo: demo([8453, 42161, 146]), known: true };
  state.gateOpen = false;
  state.tracking = null;
  state.running = [];
});

describe('the Sodax page: the form with the USDT gate open and shut', () => {
  it('gate open: Base’s USDT pays and Arbitrum’s USDT is received', () => {
    state.gateOpen = true;
    const html = render(USDT_PAIR);
    expect(select(html, 'from-token')).toMatchObject({ selected: 'base:USDT' });
    expect(select(html, 'from-token').options).toContain('base:USDT');
    expect(select(html, 'to-token')).toEqual({ options: ['arbitrum:USDT'], selected: 'arbitrum:USDT' });
    expect(html).not.toContain(NOT_OFFERED);
    // USDT is bridge-only: no Bridge/Swap switch.
    expect(html).not.toContain('aria-label="Bridge or swap"');
  });

  it('gate shut: the pay list has no USDT, and a USDT pair goes back to the default before it shows', () => {
    const html = render(USDT_PAIR);
    expect(select(html, 'from-token').selected).toBe('base:ETH');
    expect(select(html, 'to-token').selected).toBe('stellar:USDC');
    expect(html).toContain('You receive, on Stellar');
    for (const id of ['from-token', 'to-token']) expect(select(html, id).options.some((o) => o.endsWith(':USDT'))).toBe(false);
  });

  it('gate shut on Base → Arbitrum: USDC only, no USDT to pay or receive', () => {
    const html = render({ from: 'base:USDC', to: 'arbitrum:USDC' });
    expect(select(html, 'from-token').options).not.toContain('base:USDT');
    expect(select(html, 'to-token').options).not.toContain('arbitrum:USDT');
    state.gateOpen = true;
    expect(select(render({ from: 'base:USDC', to: 'arbitrum:USDC' }), 'from-token').options).toContain('base:USDT');
  });

  it('gate shut while a USDT bridge is tracked: the pair stays (locked), offers no USDT', () => {
    state.tracking = TRACKING;
    const html = render(USDT_PAIR);
    // Not reset: still Base → Arbitrum, though no list offers USDT with the gate shut.
    expect(html).toContain('You receive, on Arbitrum');
    expect(select(html, 'from-token').options).not.toContain('base:USDT');
    expect(select(html, 'to-token').options).toEqual([]);
  });

  for (const action of ['send', 'approve']) {
    it(`gate shut while the ${action} is in Journear’s window (not tracked yet): the pair stays, so its result isn’t lost`, () => {
      state.running = [action];
      const html = render(USDT_PAIR);
      expect(html).toContain('You receive, on Arbitrum');
      expect(html).toContain(NOT_OFFERED);
      // Once it is done (and not tracked), the reset follows.
      state.running = [];
      expect(render(USDT_PAIR)).toContain('You receive, on Stellar');
    });
  }
});

describe('the Sodax page on a chain Journear’s demo doesn’t sign on', () => {
  const ARB_USDC = { from: 'arbitrum:USDC', to: 'base:USDC' };
  const REFUSAL = 'Journear doesn’t sign on Arbitrum for this app yet.';

  const NOTE = (names: string) => `<p id="closed-chains" class="muted small seg-note">${names} available yet.</p>`;
  /** The buttons of one picker: the disabled ones, and the pressed one. */
  function picker(html: string, label: string): { off: string[]; on: string[]; pressed: string | undefined } {
    const body = html.match(new RegExp(`aria-label="${label}"[^>]*>(.*?)</div>`, 's'))?.[1] ?? '';
    const all = [...body.matchAll(/<button([^>]*)>([^<]*)</g)].map((m) => ({ attrs: m[1] ?? '', name: m[2] ?? '' }));
    const names = (list: typeof all) => list.map((b) => b.name);
    return { off: names(all.filter((b) => b.attrs.includes('disabled'))), on: names(all.filter((b) => !b.attrs.includes('disabled'))), pressed: all.find((b) => b.attrs.includes('aria-pressed="true"'))?.name };
  }

  it('Sonic switched off: it is shown in both pickers, can’t be chosen, and a line says it isn’t available yet', () => {
    state.view = { demo: demo([8453, 42161]), known: true };
    const html = render({ from: 'base:ETH', to: 'stellar:USDC' });
    expect(picker(html, 'From')).toEqual({ off: ['Sonic'], on: ['Base', 'Arbitrum', 'Stellar'], pressed: 'Base' });
    expect(picker(html, 'To')).toEqual({ off: ['Sonic'], on: ['Arbitrum', 'Stellar'], pressed: 'Stellar' });
    expect(html).toContain(NOTE('Sonic isn’t'));
  });

  it('Sonic switched on by Journear: it can be chosen, with nothing said', () => {
    const html = render({ from: 'sonic:S', to: 'base:ETH' });
    expect(picker(html, 'From')).toEqual({ off: [], on: ['Base', 'Arbitrum', 'Stellar', 'Sonic'], pressed: 'Sonic' });
    expect(html).not.toContain('available yet');
  });

  it('a pair on a network that isn’t available, either end, goes back to the start before it shows', () => {
    state.view = { demo: demo([8453, 42161]), known: true };
    for (const pair of [{ from: 'sonic:USDC', to: 'base:USDC' }, { from: 'base:USDC', to: 'sonic:USDC' }]) {
      const html = render(pair);
      expect(select(html, 'from-token').selected).toBe('base:ETH');
      expect(select(html, 'to-token').selected).toBe('stellar:USDC');
      expect(html).not.toContain(NOT_OFFERED);
    }
  });

  it('without Base, the form starts on the first pair that is available', () => {
    state.view = { demo: demo([42161]), known: true };
    const html = render({ from: 'base:ETH', to: 'stellar:USDC' });
    expect(picker(html, 'From')).toEqual({ off: ['Base', 'Sonic'], on: ['Arbitrum', 'Stellar'], pressed: 'Arbitrum' });
    expect(picker(html, 'To').pressed).toBe('Stellar');
    expect(html).toContain(NOTE('Base and Sonic aren’t'));
  });

  it('with no pair available, the page still renders: every network is off, and it says so', () => {
    state.view = { demo: demo([]), known: true };
    const html = render({ from: 'base:ETH', to: 'stellar:USDC' });
    expect(picker(html, 'From').on).toEqual([]);
    expect(picker(html, 'To').on).toEqual([]);
    expect(html).toContain(NOT_OFFERED);
  });

  it('the demo off, or not known yet: every network can be chosen, as before', () => {
    for (const known of [true, false]) {
      state.view = { demo: null, known };
      const html = render({ from: 'sonic:S', to: 'base:ETH' });
      expect(picker(html, 'From')).toEqual({ off: [], on: ['Base', 'Arbitrum', 'Stellar', 'Sonic'], pressed: 'Sonic' });
      expect(html).not.toContain('available yet');
    }
  });

  it('switched off while a transaction is in Journear’s window: the pair stays with its tokens, and the page says Journear doesn’t sign there', () => {
    state.view = { demo: demo([8453]), known: true };
    state.running = ['send'];
    const html = render(ARB_USDC);
    expect(select(html, 'from-token').selected).toBe('arbitrum:USDC');
    expect(html).toContain(REFUSAL);
    expect(html).not.toContain('Approve USDC');
  });

  it('the demo off: one short sentence', () => {
    state.view = { demo: null, known: true };
    const html = render(ARB_USDC);
    expect(html).toContain('Mainnet signing is off for this app: ask Journear to turn it on.');
    expect(html).not.toContain(REFUSAL);
  });

  it('the demo on, or not known yet: no notice, no limit and no warning before anything is refused', () => {
    for (const view of [{ demo: demo([8453, 42161, 146]), known: true }, { demo: null, known: false }]) {
      state.view = view;
      for (const pair of [ARB_USDC, { from: 'base:ETH', to: 'stellar:USDC' }]) {
        const html = render(pair);
        expect(html).not.toContain('class="notice"');
        expect(html.slice(0, html.indexOf('For developers'))).not.toMatch(/9\.99|\$10|real funds|may be lost|slippage|solver|vault|refund|minimum/i);
      }
    }
  });

  it('signed out: the way to sign in where the button is, and the code folded', () => {
    const html = render({ from: 'base:ETH', to: 'stellar:USDC' });
    expect(html).toContain('Sign in to swap');
    expect(html).toContain('<details class="fold fold-section"><summary>For developers</summary>');
    expect(html).not.toMatch(/<details[^>]* open/);
  });
});

describe('a bridge Journear can’t check yet: the line follows the token', () => {
  const unknown = new ProviderRpcError(4100, 'refused', { code: 4100, reason: 'mainnet_demo_unknown_call' });
  const shown = (symbol: string) =>
    renderToStaticMarkup(
      createElement(HanaProvider, { config: { publishableKey: 'pk_test_example', environment: 'sandbox-dev' } }, createElement(SigningError, { error: unknown, chain: 'base', flow: 'bridge', symbol })),
    );

  it('USDC offers Swap; USDT says to try again later', () => {
    expect(shown('USDC')).toContain('To move USDC now, choose Swap above.');
    expect(shown('USDT')).toContain('USDT can only be bridged here, so try again later.');
    expect(shown('USDT')).not.toContain('choose Swap');
  });
});
