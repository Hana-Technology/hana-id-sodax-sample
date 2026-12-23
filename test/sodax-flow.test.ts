// @vitest-environment happy-dom
// The Sodax page in a browser-like DOM, with its effects, timers and clicks: what is built and when, what the click
// signs, and what happens to a transaction once it may be out. Journear's wallet, Sodax and the chains are fakes; the
// page, its tracker and its record of sent transactions (src/swap/sent.ts) are the real ones. Nothing is requested.
import { HanaError, ProviderRpcError } from '@hana-id/web';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Args {
  pair: { from: { chain: string; symbol: string }; to: { chain: string } };
  srcAddress: string;
  dstAddress: string;
  amountIn: bigint;
  quoted: bigint;
}
interface Built {
  chain: string;
  dstChain: string;
  srcAddress: string;
  dstAddress: string;
  tx: { from: string; amount: bigint };
}
interface Pending<T> {
  what: T;
  resolve(v: unknown): void;
  reject(e: unknown): void;
}

const h = vi.hoisted(() => ({
  hana: {} as Record<string, unknown>,
  view: {} as { demo: unknown; known: boolean },
  balances: {} as Record<string, unknown>,
  /** The balances a refresh reads: token id → amount, or undefined when the read fails. */
  chain: {} as Record<string, bigint | undefined>,
  refreshes: 0,
  quotes: [] as number[],
  builds: [] as { amount: bigint; at: number; quoted: bigint }[],
  /** Set: builds wait here until the test answers them. */
  heldBuilds: null as Pending<bigint>[] | null,
  buildFails: false,
  buildCode: 'X',
  /** Set: builds come back for this wallet, whoever asked. */
  builtFor: null as string | null,
  needsApproval: false,
  sends: [] as Pending<Built>[],
  approvals: [] as Pending<unknown>[],
  submits: [] as string[],
  submitted: [] as unknown[],
  submitFails: false,
  /** Set: Sodax's answer to a hand-off waits for it. */
  submitWaits: null as Promise<void> | null,
  stage: 'pending' as string,
  /** Set: the page's own `quote` and `bridgeLimit` run, on a Sodax that answers while this says so. */
  sodaxUp: null as (() => boolean) | null,
  asked: [] as number[],
  /** The page's own `quote` and `bridgeLimit`, loaded with the tab: loading them in the call takes real time, which the fake clock doesn't wait for. */
  real: {} as { quote: typeof import('../src/sodax/swap').quote; bridgeLimit: typeof import('../src/sodax/bridge').bridgeLimit },
}));

// Each test loads the page afresh, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

vi.stubGlobal(
  'fetch',
  vi.fn(() => {
    throw new Error('network blocked');
  }),
);

vi.mock('@hana-id/react', async (original) => ({ ...(await original<object>()), useHana: () => h.hana, useMainnetDemo: () => h.view }));
vi.mock('../src/sodax/providers', () => {
  const none = () => ({});
  return { baseMainnetProvider: none, arbitrumMainnetProvider: none, stellarMainnetProvider: none, sonicMainnetProvider: none, baseSepoliaProvider: none };
});
vi.mock('../src/balances/useBalances', async (original) => ({ ...(await original<object>()), useBalances: () => h.balances }));

const HEX = `0x${'cc'.repeat(20)}`;
const INTENT = {
  ...{ intentId: 7n, creator: HEX, inputToken: HEX, outputToken: HEX, inputAmount: 5n, minOutputAmount: 4n, deadline: 1_800_000_300n },
  ...{ allowPartialFill: false, srcChain: 30n, dstChain: 27n, srcAddress: HEX, dstAddress: HEX, solver: HEX, data: '0x' },
};

const build = (kind: 'swap' | 'bridge') => (a: Args) => {
  h.builds.push({ amount: a.amountIn, at: Date.now(), quoted: a.quoted });
  if (h.buildFails) return new Promise((resolve) => setTimeout(() => resolve({ ok: false, code: h.buildCode, message: 'no route' }), 300));
  const built = {
    chain: a.pair.from.chain,
    dstChain: a.pair.to.chain,
    srcAddress: h.builtFor ?? a.srcAddress,
    dstAddress: a.dstAddress,
    tx: { from: a.srcAddress, amount: a.amountIn },
    minOutputAmount: a.quoted,
    delivered: a.quoted,
    deadline: BigInt(Math.floor(Date.now() / 1000) + 300),
    builtAt: Date.now(),
    intentHash: `0x${'aa'.repeat(32)}`,
    relayData: { address: `0x${'cc'.repeat(32)}`, payload: '0xbeef' },
    intent: INTENT,
  };
  const result = kind === 'swap' ? { ok: true, swap: built } : { ok: true, bridge: built };
  if (!h.heldBuilds) return Promise.resolve(result);
  const held = h.heldBuilds;
  return new Promise((resolve, reject) => held.push({ what: a.amountIn, resolve: () => resolve(result), reject }));
};
const approval = async (a: Args) => (h.needsApproval ? { ok: true, needed: true, tx: { from: a.srcAddress } } : { ok: true, needed: false });
const submit = async (b: Built, hash: string) => {
  h.submits.push(hash);
  h.submitted.push(b);
  await h.submitWaits;
  return h.submitFails ? { ok: false, code: '-5', message: 'queue full' } : { ok: true, via: 'backend' };
};
const status = async () => ({ stage: h.stage, source: 'backend', detail: null });
const ownerOf = (b: Built, o: { srcAddress: string; dstAddress: string }) => (b.srcAddress === o.srcAddress && b.dstAddress === o.dstAddress ? null : 'It was built for another wallet.');

vi.mock('../src/sodax/sodax', () => {
  const answer = (value: unknown, error: unknown) => {
    h.asked.push(Date.now());
    return h.sodaxUp!() ? { ok: true, value } : { ok: false, error };
  };
  const token = (chainKey: string, symbol: string) => ({ chainKey, symbol, address: `${chainKey}:${symbol}` });
  return {
    getSodax: async () => ({
      swaps: { getQuote: async () => answer({ quoted_amount: 5_000_000n }, { detail: { code: 'UNKNOWN', message: 'Failed to fetch' } }) },
      config: { findSupportedTokenBySymbol: token },
      bridge: {
        isBridgeable: () => true,
        getBridgeableAmount: async () => answer({ amount: 10n ** 12n, decimals: 6, type: 'DEPOSIT_LIMIT' }, { code: 'LOOKUP_FAILED', message: 'HTTP request failed. Status: 503' }),
      },
    }),
  };
});
vi.mock('../src/sodax/swap', async (original) => ({
  ...(await original<object>()),
  tokenProblems: async () => new Map(),
  quote: async (pair: never, amount: bigint, signal?: AbortSignal) => {
    if (h.sodaxUp) return h.real.quote(pair, amount, signal);
    h.quotes.push(Date.now());
    return { ok: true, quotedAmount: amount > 10n ** 12n ? amount / 100_000_000n : amount };
  },
  checkApproval: approval,
  buildSwap: build('swap'),
  checkBuiltFor: ownerOf,
  sendSwap: (what: Built) => new Promise((resolve, reject) => h.sends.push({ what, resolve, reject })),
  sendApproval: (what: unknown) => new Promise((resolve, reject) => h.approvals.push({ what, resolve, reject })),
  submitToSodax: submit,
  swapStatus: status,
}));
vi.mock('../src/sodax/bridge', async (original) => ({
  ...(await original<object>()),
  bridgeLimit: async (pair: never, signal?: AbortSignal) =>
    h.sodaxUp
      ? h.real.bridgeLimit(pair, signal)
      : { ok: true, limit: { amount: 10n ** 12n, decimals: 6, type: 'DEPOSIT_LIMIT' } },
  checkBridgeApproval: approval,
  buildBridge: build('bridge'),
  checkBridgeBuiltFor: ownerOf,
  isBridgeStale: (b: { builtAt: number }) => Date.now() - b.builtAt > 120_000,
  submitBridge: submit,
  bridgeStatus: status,
}));

type Page = typeof import('../src/pages/SodaxPage').SodaxPage;
/** The page as a tab that has just loaded it: its memory is empty, the browser's storage is not. */
async function openTab(): Promise<Page> {
  vi.resetModules();
  const { SodaxPage } = await import('../src/pages/SodaxPage');
  const { quote } = await vi.importActual<typeof import('../src/sodax/swap')>('../src/sodax/swap');
  const { bridgeLimit } = await vi.importActual<typeof import('../src/sodax/bridge')>('../src/sodax/bridge');
  h.real = { quote, bridgeLimit };
  return SodaxPage;
}
let page: Page;

const A = { evm: `0x${'11'.repeat(20)}`, stellar: `G${'A'.repeat(55)}` };
const B = { evm: `0x${'22'.repeat(20)}`, stellar: `G${'B'.repeat(55)}` };
const HASH = `0x${'ab'.repeat(32)}`;
const USDC_BRIDGE = { from: 'base:USDC', to: 'stellar:USDC' };
const USDC_SWAP = { from: 'base:USDC', to: 'stellar:XLM' };
/** Journear's answers: the user closed the window, and a broadcast whose answer was lost. */
const DECLINED = new ProviderRpcError(4001, 'closed', { reason: 'window_closed' });
const LOST = new ProviderRpcError(-32603, 'EVM RPC request failed: signal timed out');

const client = {};
const demo = { evmChains: [8453, 42161, 146], stellarNetworkPassphrase: 'Public Global Stellar Network ; September 2015', txCapUsd: '9.99', txCapUsdMicros: '9990000', prices: null };
const signIn = (a: typeof A) => (h.hana = { client, status: 'logged_in', addresses: a, supportId: 'S', error: null });

const ok = (value: unknown) => ({ status: 'ok', value });
/** What the page knows of the balances; `h.chain` is what a refresh finds. */
function showBalances() {
  const evm = (chain: string) => ({ amounts: new Map(Object.entries(h.chain).filter(([id, v]) => id.startsWith(chain) && v !== undefined)) });
  const usdc = h.chain['stellar:USDC'];
  const stellar = { exists: true, spendableXlm: 10n ** 9n, balances: new Map(usdc === undefined ? [] : [['stellar:USDC', { amount: usdc, trustline: true }]]) };
  const snapshot = { base: evm('base:'), arbitrum: evm('arbitrum:'), sonic: evm('sonic:'), stellar };
  h.balances = {
    base: ok(snapshot.base),
    arbitrum: ok(snapshot.arbitrum),
    sonic: ok(snapshot.sonic),
    stellar: ok(stellar),
    prices: ok(new Map()),
    latest: () => snapshot,
    refresh,
  };
  return snapshot;
}
const refresh = async () => {
  h.refreshes++;
  return showBalances();
};

let root: Root;
let el: HTMLElement;
const mount = () => {
  el = document.createElement('div');
  document.body.appendChild(el);
  root = createRoot(el);
};
const leave = () => act(async () => root.unmount());
/** Reloads the tab: the page's memory is gone, and so is whatever was waiting for Journear's window. */
async function reload(start?: { from: string; to: string }) {
  await leave();
  el.remove();
  page = await openTab();
  mount();
  await render(start);
  await pass(100);
}
const render = (start?: { from: string; to: string }) => act(async () => root.render(createElement(page, start ? { start } : {})));
async function pass(ms: number) {
  const step = ms > 20_000 ? 1000 : 100;
  for (let t = 0; t < ms; t += step) await act(async () => void (await vi.advanceTimersByTimeAsync(step)));
}
const settle = (f: () => void) => act(async () => f());

const buttons = (name: RegExp) => Array.from(el.querySelectorAll('button')).filter((b) => name.test(b.textContent?.trim() ?? ''));
/** The page's main button: the last one of that name (the Bridge/Swap switch comes before it). */
const main = () => buttons(/^(Swap|Bridge|Getting ready|Waiting for Journear)$/).filter((b) => b.classList.contains('btn')).at(-1);
const ready = () => main()?.disabled === false;
const press = (b: HTMLElement | undefined) => act(async () => void b?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const amountField = () => el.querySelector<HTMLInputElement>('#amount')!;
const type = (v: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(amountField(), v);
    amountField().dispatchEvent(new Event('input', { bubbles: true }));
  });
/** What the user reads: the page without its folded parts. */
const text = () => {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('details').forEach((d) => d.remove());
  return copy.textContent ?? '';
};
const showTab = (shown: boolean) =>
  act(async () => {
    Object.defineProperty(document, 'hidden', { value: !shown, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });

beforeEach(async () => {
  localStorage.clear();
  page = await openTab();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  Object.assign(h, {
    view: { demo, known: true },
    chain: { 'base:ETH': 10n ** 18n, 'base:USDC': 10n ** 9n, 'stellar:USDC': 500n },
    refreshes: 0,
    quotes: [],
    builds: [],
    heldBuilds: null,
    buildFails: false,
    buildCode: 'X',
    builtFor: null,
    needsApproval: false,
    sends: [],
    approvals: [],
    submits: [],
    submitted: [],
    submitFails: false,
    submitWaits: null,
    stage: 'pending',
    sodaxUp: null,
    asked: [],
  });
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  signIn(A);
  showBalances();
  mount();
});
afterEach(async () => {
  await leave();
  el.remove();
  vi.useRealTimers();
});

describe('what is signed is what is shown', () => {
  it('the click sends the transaction built for the amount on the page', async () => {
    await render();
    await type('0.003');
    await pass(1000);
    await press(main());
    expect(h.sends.map((s) => s.what.tx)).toEqual([{ from: A.evm, amount: 3_000_000_000_000_000n }]);
    expect(amountField().value).toBe('0.003');
  });

  it('an old build that answers late, before or after the new one, is never the one sent', async () => {
    for (const order of ['before', 'after']) {
      h.heldBuilds = [];
      h.sends = [];
      await render();
      await type('0.002');
      await pass(1000);
      await type('0.003');
      if (order === 'before') {
        await settle(() => h.heldBuilds![0]!.resolve(0));
        expect(ready()).toBe(false);
      }
      await pass(1000);
      expect(h.heldBuilds).toHaveLength(2);
      expect(ready()).toBe(false);
      await settle(() => h.heldBuilds![1]!.resolve(0));
      if (order === 'after') await settle(() => h.heldBuilds![0]!.resolve(0));
      await press(main());
      expect(h.sends.map((s) => s.what.tx.amount)).toEqual([3_000_000_000_000_000n]);
      await leave();
      localStorage.clear();
      page = await openTab();
      mount();
    }
  });

  it('another account: what was built for the first one is thrown away', async () => {
    await render();
    await pass(1000);
    expect(ready()).toBe(true);
    h.heldBuilds = [];
    signIn(B);
    await render();
    expect(ready()).toBe(false);
    await pass(1000);
    await settle(() => h.heldBuilds!.at(-1)!.resolve(0));
    await press(main());
    expect(h.sends.map((s) => s.what.srcAddress)).toEqual([B.evm]);
  });

  it('a transaction built too long ago is not sent: it is built again, and the next click sends', async () => {
    for (const start of [undefined, USDC_BRIDGE]) {
      h.sends = [];
      await render(start);
      await type(start ? '5' : '0.002');
      await pass(2000);
      // Asleep: the clock moved on, no timer ran.
      vi.setSystemTime(Date.now() + 20 * 60_000);
      await press(main());
      expect(h.sends).toHaveLength(0);
      expect(text()).toContain(`That took too long, so nothing was signed. Press ${start ? 'Bridge' : 'Swap'} again.`);
      await pass(2000);
      await press(main());
      expect(h.sends).toHaveLength(1);
      await leave();
      localStorage.clear();
      page = await openTab();
      mount();
    }
  });
});

describe('the click', () => {
  it('sends nothing when what was built is for another wallet', async () => {
    for (const start of [undefined, USDC_BRIDGE]) {
      h.builtFor = B.evm;
      await render(start);
      await type(start ? '5' : '0.002');
      await pass(2000);
      expect(ready()).toBe(true);
      await press(main());
      expect(h.sends).toHaveLength(0);
      expect(text()).toContain('It was built for another wallet. Nothing was signed. Try again.');
      h.builtFor = null;
      await pass(2000);
      await press(main());
      expect(h.sends.map((s) => s.what.srcAddress)).toEqual([A.evm]);
      h.sends = [];
      await leave();
      localStorage.clear();
      page = await openTab();
      mount();
    }
  });

  it('sends in the click itself, once, however often it is pressed', async () => {
    await render();
    await pass(1000);
    const b = main()!;
    let inClick = -1;
    await act(async () => {
      b.click();
      inClick = h.sends.length; // still synchronous: nothing was awaited first
      b.click();
      b.click();
    });
    expect(inClick).toBe(1);
    expect(h.sends).toHaveLength(1);
    expect(main()!.textContent).toBe('Waiting for Journear');
    expect(ready()).toBe(false);
  });

  it('an ERC-20 is approved first, also in the click; Swap opens once the allowance is there', async () => {
    h.needsApproval = true;
    await render(USDC_SWAP);
    await type('5');
    await pass(1000);
    expect(ready()).toBe(false);
    let inClick = -1;
    await act(async () => {
      buttons(/^Approve USDC$/)[0]!.click();
      inClick = h.approvals.length;
    });
    expect(inClick).toBe(1);
    expect(amountField().disabled).toBe(true);
    expect(ready()).toBe(false);
    h.needsApproval = false;
    await settle(() => h.approvals[0]!.resolve({ hash: HASH, ok: true }));
    await pass(100);
    expect(buttons(/^Approve USDC$/)).toHaveLength(0);
    expect(ready()).toBe(true);
    expect(h.sends).toHaveLength(0);
  });
});

describe('while Journear’s window is open', () => {
  it('nothing in the form can be changed, and it opens again when the user declines', async () => {
    await render(USDC_BRIDGE);
    await type('5');
    await pass(2000);
    const controls = () => Array.from(el.querySelectorAll<HTMLButtonElement>('#swap .seg button, #swap select, #swap input, #swap .amount-tools button'));
    expect(controls().length).toBeGreaterThan(8);
    expect(controls().some((c) => !c.disabled)).toBe(true);
    await press(main());
    expect(controls().filter((c) => !c.disabled)).toEqual([]);
    await settle(() => h.sends[0]!.reject(DECLINED));
    expect(amountField().disabled).toBe(false);
    expect(text()).toContain('Not signed.');
    expect(ready()).toBe(true);
  });

  it('nothing is quoted or built', async () => {
    await render();
    await pass(1000);
    await press(main());
    h.builds = [];
    h.quotes = [];
    await pass(300_000);
    expect([h.builds.length, h.quotes.length]).toEqual([0, 0]);
  });

  it('leaving the page: the transaction still reaches Sodax, once, and the page shows it when opened again', async () => {
    await render();
    await type('0.003');
    await pass(1000);
    await press(main());
    await leave();
    mount();
    await render();
    // Back before the answer: still waiting, no second send.
    expect(main()!.textContent).toBe('Waiting for Journear');
    expect(amountField().value).toBe('0.003');
    expect(ready()).toBe(false);
    await leave();
    await settle(() => h.sends[0]!.resolve(HASH));
    await pass(100);
    expect(h.submits).toEqual([HASH]);
    mount();
    await render();
    await pass(100);
    expect(el.querySelector('#progress a')?.getAttribute('href')).toContain(HASH);
    expect(main()).toBeUndefined();
    expect(h.submits).toEqual([HASH]);
    expect(h.sends).toHaveLength(1);
  });

  it('changing account: the first account’s transaction reaches Sodax, and shows only for that account', async () => {
    await render();
    await pass(1000);
    await press(main());
    signIn(B);
    await render();
    await settle(() => h.sends[0]!.resolve(HASH));
    await pass(1000);
    expect(h.submits).toEqual([HASH]);
    expect(el.querySelector('#progress')).toBeNull();
    signIn(A);
    await render();
    expect(el.querySelector('#progress a')?.getAttribute('href')).toContain(HASH);
  });
});

describe('two accounts, each with a swap', () => {
  for (const lost of [false, true]) {
    it(`the first one’s arrives while the second one’s ${lost ? 'answer was lost' : 'window is open'}: the second one is kept`, async () => {
      await render();
      await pass(1000);
      await press(main());
      await settle(() => h.sends[0]!.resolve(HASH));
      signIn(B);
      await render();
      await pass(1000);
      await press(main());
      expect(h.sends.map((s) => s.what.srcAddress)).toEqual([A.evm, B.evm]);
      if (lost) await settle(() => h.sends[1]!.reject(LOST));
      signIn(A);
      await render();
      h.chain['stellar:USDC'] = 70_000_500n;
      await pass(10_000);
      expect(text()).toContain('Arrived on Stellar');
      signIn(B);
      await render();
      await pass(2000);
      expect(text()).not.toContain('Arrived');
      expect(amountField().disabled).toBe(true);
      if (lost) {
        expect(text()).toContain('It may still have gone through');
        expect(main()).toBeUndefined();
      } else {
        expect(main()!.textContent).toBe('Waiting for Journear');
        expect(ready()).toBe(false);
      }
    });
  }
});

describe('a send that failed', () => {
  it('no coin for the fee: says so in one line, and it can be tried again', async () => {
    for (const [start, message, line] of [
      [undefined, 'insufficient funds for gas * price + value', 'You need a little ETH on Base for the network fee.'],
      [{ from: 'sonic:USDC', to: 'stellar:XLM' }, 'gas required exceeds allowance (0)', 'You need a little S on Sonic for the network fee.'],
    ] as const) {
      h.chain['sonic:USDC'] = 10n ** 9n;
      showBalances();
      await render(start);
      await type(start ? '5' : '0.002');
      await pass(1000);
      await press(main());
      await settle(() => h.sends.at(-1)!.reject(new ProviderRpcError(-32000, message)));
      expect(text()).toContain(line);
      expect(text()).not.toMatch(/gone through|Not signed|didn’t work/);
      expect(ready()).toBe(true);
      await leave();
      mount();
    }
  });

  it('refused: "Not signed.", and it can be tried again', async () => {
    for (const code of [4001, 4100]) {
      await render();
      await pass(1000);
      await press(main());
      await settle(() => h.sends.at(-1)!.reject(new ProviderRpcError(code, 'no')));
      expect(text()).toContain('Not signed.');
      expect(ready()).toBe(true);
    }
  });

  it('stopped before anything was sent, though not refused: no "Not signed.", no "check first"', async () => {
    await render();
    await pass(1000);
    await press(main());
    await settle(() => h.sends[0]!.reject(new HanaError('popup_blocked', 'x')));
    expect(text()).toContain('That didn’t work.');
    expect(text()).not.toMatch(/Not signed|gone through/);
    expect(ready()).toBe(true);
  });

  it('the answer was lost: says to check first, and offers no second send until the user starts a new one', async () => {
    await render();
    await pass(1000);
    await press(main());
    await settle(() => h.sends[0]!.reject(LOST));
    expect(text()).toContain('That didn’t work. It may still have gone through: check Basescan first.');
    expect(text()).not.toContain('Not signed');
    expect(el.querySelector(`.notice a[href$="/address/${A.evm}"]`)).not.toBeNull();
    expect(main()).toBeUndefined();
    await leave();
    mount();
    await render();
    await pass(300_000);
    expect(main()).toBeUndefined();
    expect(text()).toContain('It may still have gone through');
    await press(buttons(/^New swap$/)[0]);
    expect(amountField().value).toBe('');
    expect(text()).not.toContain('gone through');
    expect(ready()).toBe(false);
  });

  it('an approval whose answer was lost: the allowance is read again before it is asked for again', async () => {
    h.needsApproval = true;
    await render(USDC_SWAP);
    await type('5');
    await pass(1000);
    await press(buttons(/^Approve USDC$/)[0]);
    await settle(() => h.approvals[0]!.reject(LOST));
    expect(text()).toContain('It may still have gone through');
    expect(text()).not.toContain('Not approved');
    expect(buttons(/^Approve USDC$/)).toHaveLength(0);
    h.needsApproval = false;
    await press(buttons(/^Check again$/)[0]);
    await pass(1000);
    expect(text()).not.toContain('gone through');
    expect(ready()).toBe(true);
  });

  it('an approval the user declined: "Not approved.", and Approve stays', async () => {
    h.needsApproval = true;
    await render(USDC_SWAP);
    await type('5');
    await pass(1000);
    await press(buttons(/^Approve USDC$/)[0]);
    await settle(() => h.approvals[0]!.reject(DECLINED));
    expect(text()).toContain('Not approved.');
    expect(buttons(/^Approve USDC$/)).toHaveLength(1);
  });
});

describe('building in the background', () => {
  it('a waiting swap is built again every 90 seconds, from a new quote', async () => {
    await render();
    await pass(1000);
    expect(h.builds).toHaveLength(1);
    await pass(85_000);
    expect(h.builds).toHaveLength(1);
    await pass(10_000);
    expect([h.quotes.length, h.builds.length]).toEqual([2, 2]);
    expect(ready()).toBe(true);
  });

  it('not in a hidden tab: it waits until the tab shows, then builds once', async () => {
    await render();
    await pass(1000);
    await showTab(false);
    await pass(3_600_000);
    expect(h.builds).toHaveLength(1);
    await showTab(true);
    await pass(2000);
    expect(h.builds).toHaveLength(2);
  });

  it('not again and again when Journear doesn’t sign for this app, and not at all with no amount', async () => {
    h.view = { demo: null, known: true };
    await render();
    await pass(600_000);
    expect(h.builds.length).toBeLessThanOrEqual(1);
    h.view = { demo, known: true };
    await type('');
    h.builds = [];
    h.quotes = [];
    await pass(600_000);
    expect([h.quotes.length, h.builds.length]).toEqual([0, 0]);
  });

  it('stops when the page is left', async () => {
    await render();
    await pass(1000);
    await leave();
    await pass(600_000);
    expect(h.builds).toHaveLength(1);
    mount();
  });

  it('a failed build is not repeated by itself; "Try again" builds from a new quote', async () => {
    h.buildFails = true;
    await render();
    await pass(5000); // in small steps, so each state of the build is rendered
    await pass(600_000);
    expect([h.quotes.length, h.builds.length]).toEqual([1, 1]);
    expect(text()).toContain('Sodax couldn’t prepare the swap.');
    h.buildFails = false;
    await press(buttons(/^Try again$/)[0]);
    await pass(1000);
    expect([h.quotes.length, h.builds.length]).toEqual([2, 2]);
    expect(ready()).toBe(true);
  });
});

describe('when Sodax doesn’t answer', () => {
  const PAUSED = 'Sodax isn’t answering right now. Trying again soon.';
  /** Down for the first `n` requests, then up. */
  const downFor = (n: number) => (h.sodaxUp = () => h.asked.length > n);
  const gaps = () => h.asked.slice(1).map((at, i) => Math.round((at - h.asked[i]!) / 1000));

  it('one failed price: asked again after 2 s, and the user sees nothing of it', async () => {
    downFor(1);
    await render();
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
      await pass(100);
      seen.push(text());
    }
    expect(seen.join()).not.toMatch(/answer|busy|Try again/);
    expect(gaps()).toEqual([2]);
    expect(text()).toContain('You receive about');
    expect(ready()).toBe(true);
  });

  it('two failed prices: says so, and asks once more by itself when the pause ends', async () => {
    downFor(2);
    await render();
    await pass(5000);
    expect(text()).toContain(PAUSED);
    expect(text()).not.toMatch(/busy|minutes/);
    expect(buttons(/^Try again$/)).toHaveLength(1);
    await pass(19_000);
    expect(h.asked).toHaveLength(2);
    await pass(10_000);
    expect(h.asked).toHaveLength(3);
    expect(text()).not.toContain(PAUSED);
    expect(ready()).toBe(true);
  });

  it('still down: one request per pause, each pause longer, however often the user clicks or types', async () => {
    downFor(1000);
    await render();
    await pass(5000);
    for (let i = 0; i < 5; i++) {
      await press(buttons(/^Try again$/)[0]);
      await type(`0.00${i + 1}`);
      await pass(1000);
    }
    expect(h.asked).toHaveLength(2);
    await pass(500_000);
    // The pause (30, 60, 120, 240 s), then the page's own short wait before a request; never sooner.
    [2, 30, 60, 120, 240].forEach((s, i) => {
      expect(gaps()[i]).toBeGreaterThanOrEqual(s);
      expect(gaps()[i]).toBeLessThanOrEqual(s + 3);
    });
    expect(h.builds).toHaveLength(0);
    expect(text()).toContain(PAUSED);
  });

  it('typing after a failed price asks for the new amount only', async () => {
    downFor(1);
    await render();
    await pass(1000);
    await type('0.003');
    await pass(1000);
    await type('0.004');
    await pass(4000);
    expect(h.asked).toHaveLength(2);
    expect(h.builds.map((b) => b.amount)).toEqual([4_000_000_000_000_000n]);
  });

  it('in a hidden tab it waits until the tab shows', async () => {
    downFor(2);
    await render();
    await pass(5000);
    await showTab(false);
    await pass(600_000);
    expect(h.asked).toHaveLength(2);
    await showTab(true);
    await pass(2000);
    expect(h.asked).toHaveLength(3);
    expect(text()).toContain('You receive about');
  });

  it('a pause met by the bridge limit ends by itself too', async () => {
    downFor(0);
    const { noteSodaxFailure } = await import('../src/sodax/cooldown');
    noteSodaxFailure();
    await render(USDC_BRIDGE);
    await type('5');
    await pass(5000);
    expect(text()).toContain(PAUSED);
    expect(h.asked).toHaveLength(0);
    await pass(28_000);
    expect(h.asked).toHaveLength(1);
    await pass(2000);
    expect(ready()).toBe(true);
  });

  it('a failed bridge limit: one more try, then a line that promises nothing', async () => {
    downFor(1000);
    await render(USDC_BRIDGE);
    await type('5');
    await pass(5000);
    expect(gaps()).toEqual([2]);
    expect(text()).toContain('Sodax couldn’t answer. Try again');
    expect(text()).not.toMatch(/busy|Trying again/);
  });

  it('a build stopped by the pause is not asked again by itself, and doesn’t say it will be', async () => {
    h.buildFails = true;
    h.buildCode = 'SODAX_UNAVAILABLE';
    await render();
    await pass(5000);
    await pass(600_000);
    expect(h.builds).toHaveLength(1);
    expect(text()).toContain('Sodax isn’t answering right now. Try again');
    expect(text()).not.toContain('Trying again');
  });

  it('not enough balance: the price still shows, and nothing is built', async () => {
    h.chain = { ...h.chain, 'base:ETH': 0n };
    showBalances();
    await render();
    await pass(5000);
    expect(text()).toContain('You only have 0 ETH.');
    expect(text()).toContain('You receive about');
    expect([h.quotes.length, h.builds.length]).toEqual([1, 0]);
  });
});

describe('after the send', () => {
  async function send(start?: { from: string; to: string }) {
    await render(start);
    await type(start ? '5' : '0.002');
    await pass(2000);
    await press(main());
    await settle(() => h.sends[0]!.resolve(HASH));
  }

  it('"Arrived" only when the balance goes up, counted from the balance at the click', async () => {
    await render();
    await pass(1000);
    // Another payment came in since the page read the balances.
    h.chain['stellar:USDC'] = 20_000_500n;
    await press(main());
    await settle(() => h.sends[0]!.resolve(HASH));
    h.stage = 'solved';
    await pass(60_000);
    expect(text()).toContain('Arrives on Stellar');
    expect(text()).not.toContain('Arrived');
    h.chain['stellar:USDC'] = 70_000_500n;
    await pass(10_000);
    expect(text()).toContain('Arrived on Stellar');
    expect(text()).toContain('+5 USDC');
  });

  it('once arrived, the page opens on an empty record', async () => {
    await send();
    h.chain['stellar:USDC'] = 70_000_500n;
    await pass(10_000);
    expect(text()).toContain('Arrived on Stellar');
    await leave();
    mount();
    await render();
    expect(el.querySelector('#progress')).toBeNull();
  });

  it('a failed swap and a failed bridge each say what happens next', async () => {
    h.stage = 'failed';
    await send();
    await pass(1000);
    expect(text()).toContain('Sodax didn’t finish the swap');
    expect(text()).toContain('If it isn’t filled in time, Sodax returns your ETH.');
    await press(buttons(/^New swap$/)[0]);
    await leave();
    mount();
    h.sends = [];
    await send(USDC_BRIDGE);
    await pass(1000);
    expect(text()).toContain('Sodax didn’t finish the bridge');
    expect(text()).toContain('Contact Journear support with your Support ID and the transaction link.');
    expect(text()).not.toContain('Sodax returns');
  });

  it('the destination balance was never read: asks the user to check it, and doesn’t say it hasn’t arrived', async () => {
    h.chain['stellar:USDC'] = undefined;
    showBalances();
    await send();
    h.chain['stellar:USDC'] = 50_000_000n;
    await pass(16 * 60_000);
    expect(text()).toContain('Check your USDC balance on Stellar: this page couldn’t read it.');
    expect(text()).not.toMatch(/hasn’t arrived|Arrived/);
  });

  it('it was read, and nothing came in 15 minutes: says so, and offers to keep watching', async () => {
    await send();
    await pass(16 * 60_000);
    expect(text()).toContain('It hasn’t arrived yet.');
    expect(buttons(/^Keep watching$/)).toHaveLength(1);
  });

  it('Sodax didn’t take it: says it is already sent, and nothing about where the funds are', async () => {
    h.submitFails = true;
    await send();
    await pass(1000);
    expect(text()).toContain('Sodax didn’t take it. Your transaction is already sent. The page keeps checking.');
    expect(text()).not.toMatch(/funds/);
  });
});

it('the balances are read again when the tab shows again', async () => {
  await render();
  await pass(1000);
  h.refreshes = 0;
  await showTab(false);
  expect(h.refreshes).toBe(0);
  await showTab(true);
  expect(h.refreshes).toBe(1);
});

describe('a reload', () => {
  const link = () => el.querySelector('#progress a')?.getAttribute('href');
  const entries = () => Object.values({ ...localStorage }) as string[];
  const UNKNOWN = 'This page doesn’t know if your last swap went through. Check Basescan first.';
  async function click(start?: { from: string; to: string }) {
    await render(start);
    await type(start ? '5' : '0.003');
    await pass(2000);
    await press(main());
  }
  async function send(start?: { from: string; to: string }) {
    await click(start);
    await settle(() => h.sends.at(-1)!.resolve(HASH));
    await pass(100);
  }

  it('after the send: the same status and link, no second send, and Sodax isn’t told again', async () => {
    for (const start of [undefined, USDC_BRIDGE]) {
      h.submits = [];
      h.sends = [];
      h.stage = 'pending';
      h.chain['stellar:USDC'] = 500n;
      await reload(start);
      await send(start);
      await reload();
      expect(link()).toBe(`https://basescan.org/tx/${HASH}`);
      expect(amountField().value).toBe(start ? '5' : '0.003');
      expect(amountField().disabled).toBe(true);
      expect(el.querySelector<HTMLSelectElement>('#from-token')!.value).toBe(start ? 'base:USDC' : 'base:ETH');
      expect(main()).toBeUndefined();
      expect(h.submits).toEqual([HASH]);
      h.stage = 'failed';
      await pass(7000);
      expect(text()).toContain(`Sodax didn’t finish the ${start ? 'bridge' : 'swap'}`);
      await press(buttons(/^New (swap|bridge)$/)[0]);
      await reload();
      expect(link()).toBeUndefined();
      expect(entries()).toEqual([]);
    }
  });

  it('from Stellar: its own kind of hash and link', async () => {
    const hash = 'ab'.repeat(32);
    await click({ from: 'stellar:XLM', to: 'base:USDC' });
    await settle(() => h.sends[0]!.resolve(hash));
    await reload();
    expect(link()).toMatch(new RegExp(`stellar.*/tx/${hash}$`));
  });

  it('it arrives after the reload: counted from the balance before the send, then forgotten', async () => {
    await send();
    h.chain['stellar:USDC'] = 50_000_500n;
    showBalances();
    await reload();
    expect(text()).toContain('Arrived on Stellar');
    expect(text()).toContain('+5 USDC');
    expect(entries()).toEqual([]);
  });

  it('before Sodax took it: it is handed over after the reload, with the same data', async () => {
    for (const start of [undefined, USDC_BRIDGE]) {
      h.submitted = [];
      h.submitFails = true;
      await reload(start);
      await send(start);
      h.submitFails = false;
      await reload();
      expect(h.submitted).toHaveLength(2);
      expect(h.submitted[1]).toEqual({ chain: 'base', relayData: { address: `0x${'cc'.repeat(32)}`, payload: '0xbeef' }, ...(start ? {} : { intent: INTENT }) });
      await press(buttons(/^New (swap|bridge)$/)[0]);
    }
  });

  it('while Journear’s window is open, or after its answer was lost: says it doesn’t know, and offers no second send', async () => {
    for (const lost of [false, true]) {
      await click();
      if (lost) await settle(() => h.sends.at(-1)!.reject(LOST));
      const sends = h.sends.length;
      await reload();
      await pass(200_000);
      expect(text()).toContain(UNKNOWN);
      expect(el.querySelector(`.notice a[href$="/address/${A.evm}"]`)).not.toBeNull();
      expect(text()).not.toMatch(/Sent on|Not signed|Nothing was signed|Waiting for Journear/);
      expect(main()).toBeUndefined();
      expect(amountField().disabled).toBe(true);
      expect(h.sends).toHaveLength(sends);
      await press(buttons(/^New swap$/)[0]);
      expect(text()).not.toContain(UNKNOWN);
      await reload();
      expect(text()).not.toContain(UNKNOWN);
      await pass(1000);
      expect(ready()).toBe(true);
    }
  });

  it('after a refusal nothing is kept', async () => {
    await click();
    expect(entries()).toHaveLength(1);
    await settle(() => h.sends[0]!.reject(DECLINED));
    expect(entries()).toEqual([]);
  });

  it('another account, or signed out: nothing of it shows; the first account sees it again', async () => {
    await send();
    signIn(B);
    await reload();
    await pass(1000);
    expect(link()).toBeUndefined();
    expect(ready()).toBe(true);
    h.hana = { client, status: 'logged_out', addresses: null, supportId: null, error: null };
    await reload();
    expect(link()).toBeUndefined();
    expect(el.innerHTML).not.toContain(HASH);
    signIn(A);
    await render();
    expect(link()).toContain(HASH);
  });

  it('"New swap" before Sodax answers: its answer doesn’t bring the entry back', async () => {
    let answer = () => {};
    h.submitWaits = new Promise<void>((resolve) => (answer = resolve));
    await send();
    expect(h.submits).toEqual([HASH]);
    expect(entries()).toHaveLength(1);
    await press(buttons(/^New swap$/)[0]);
    await settle(answer);
    await pass(100);
    expect(entries()).toEqual([]);
    await reload();
    expect(link()).toBeUndefined();
  });

  it('keeps only what it needs: no token, no support ID, and less once Sodax has it', async () => {
    await send();
    expect(entries().map((e) => JSON.parse(e))).toEqual([
      { at: expect.any(Number), form: { fromId: 'base:ETH', toId: 'stellar:USDC', amountText: '0.003', flow: 'swap' }, sent: { hash: HASH, before: '500', handOff: null } },
    ]);
  });

  it('an entry that is too old or broken is ignored, and removed when the page loads and at the next send', async () => {
    await send();
    const [key, good] = Object.entries({ ...localStorage })[0] as [string, string];
    const e = JSON.parse(good);
    const day = 24 * 60 * 60_000;
    const bad = [
      'not json',
      'null',
      '{}',
      { ...e, at: Date.now() - day },
      { ...e, at: Date.now() + day + 60_000 }, // or it would count for good
      { ...e, at: 'now' },
      { ...e, form: { ...e.form, fromId: 'base:NOPE' } },
      { ...e, form: { ...e.form, toId: 'base:USDC' } },
      { ...e, form: { ...e.form, flow: 'bridge' } },
      { ...e, form: { ...e.form, amountText: '<b>1</b>' } },
      { ...e, sent: { ...e.sent, hash: 'javascript:alert(1)' } },
      { ...e, sent: undefined },
    ];
    for (const b of bad) {
      localStorage.setItem(key, typeof b === 'string' ? b : JSON.stringify(b));
      await reload();
      expect(link(), JSON.stringify(b)).toBeUndefined();
      expect(text()).not.toContain(UNKNOWN);
      expect(entries(), JSON.stringify(b)).toEqual([]);
    }
    // Nearly a day old, or sent before the clock was set back.
    for (const at of [Date.now() - day + 60_000, Date.now() + 3_600_000]) {
      localStorage.setItem(key, JSON.stringify({ ...e, at }));
      await reload();
      expect(link()).toContain(HASH);
    }
    await press(buttons(/^New swap$/)[0]);
    await reload();
    await pass(1000);
    localStorage.setItem(key, 'not json');
    await press(main());
    expect(localStorage.getItem(key)).toBeNull();
    expect(entries()).toHaveLength(1);
  });

  it('broken data for Sodax: says it doesn’t know, and sends nothing on', async () => {
    h.submitFails = true;
    await send();
    const [key, good] = Object.entries({ ...localStorage })[0] as [string, string];
    const e = JSON.parse(good);
    h.submits = [];
    const { handOff } = e.sent;
    for (const x of [undefined, 'x', { ...handOff, relayData: { address: 'x', payload: '0x' } }, { ...handOff, intent: { ...handOff.intent, deadline: 'soon' } }, { ...handOff, intent: { ...handOff.intent, solver: 5 } }]) {
      localStorage.setItem(key, JSON.stringify({ ...e, sent: { ...e.sent, handOff: x } }));
      await reload();
      expect(text()).toContain(UNKNOWN);
      expect(text()).not.toMatch(/Sodax is|Sent on/);
      expect(main()).toBeUndefined();
    }
    expect(h.submits).toEqual([]);
  });

  it('a broken balance: still followed, and never said to have arrived', async () => {
    await send();
    const [key, good] = Object.entries({ ...localStorage })[0] as [string, string];
    const e = JSON.parse(good);
    localStorage.setItem(key, JSON.stringify({ ...e, sent: { ...e.sent, before: '-1' } }));
    await reload();
    expect(link()).toContain(HASH);
    h.chain['stellar:USDC'] = 50_000_500n;
    await pass(10_000);
    expect(text()).not.toContain('Arrived');
  });

  it('storage blocked or full: the page works from memory, as without a reload', async () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    for (const methods of [['setItem'], ['setItem', 'getItem', 'removeItem', 'key']] as const) {
      h.sends = [];
      const spies = methods.map((m) => vi.spyOn(Storage.prototype, m).mockImplementation(blocked));
      await click();
      await leave();
      mount();
      await render();
      expect(main()!.textContent).toBe('Waiting for Journear');
      await settle(() => h.sends[0]!.resolve(HASH));
      await pass(1000);
      expect(link()).toContain(HASH);
      expect(main()).toBeUndefined();
      await press(buttons(/^New swap$/)[0]);
      expect(link()).toBeUndefined();
      spies.forEach((s) => s.mockRestore());
      await reload();
    }
  });
});

describe('two tabs of one account', () => {
  interface Tab {
    page: Page;
    root: Root;
    el: HTMLElement;
  }
  const use = (t: Tab) => ({ page, root, el } = t);
  /** The browser tells the other tab; telling both changes nothing. */
  const tell = () => act(async () => void window.dispatchEvent(new Event('storage')));
  async function two(): Promise<[Tab, Tab]> {
    await render();
    await pass(1000);
    const one = { page, root, el };
    page = await openTab();
    mount();
    await render();
    await pass(1000);
    return [one, { page, root, el }];
  }
  const close = async (t: Tab) => {
    await act(async () => t.root.unmount());
    t.el.remove();
  };

  it('a send in one: the other can’t send, follows it once it is sent, and both see it arrive', async () => {
    const [one, other] = await two();
    use(one);
    await type('0.003');
    await pass(1000);
    await press(main());
    await tell();
    expect(main()!.textContent).toBe('Waiting for Journear');
    use(other);
    expect(text()).toContain('This page doesn’t know if your last swap went through.');
    expect(amountField().value).toBe('0.003');
    expect(main()).toBeUndefined();
    await settle(() => h.sends[0]!.resolve(HASH));
    await tell();
    await pass(100);
    for (const t of [one, other]) {
      use(t);
      expect(el.querySelector('#progress a')?.getAttribute('href')).toContain(HASH);
      expect(text()).not.toContain('doesn’t know');
    }
    h.chain['stellar:USDC'] = 50_000_500n;
    await pass(10_000);
    await tell();
    for (const t of [one, other]) {
      use(t);
      expect(text()).toContain('+5 USDC');
    }
    expect(localStorage.length).toBe(0);
    await close(one);
  });

  it('refused in one: the other can send again', async () => {
    const [one, other] = await two();
    use(one);
    await press(main());
    await tell();
    await settle(() => h.sends[0]!.reject(DECLINED));
    await tell();
    use(other);
    await pass(1000);
    expect(ready()).toBe(true);
    await close(one);
  });

  it('the other hasn’t heard of it yet: its click looks first, and sends nothing', async () => {
    const [one, other] = await two();
    use(one);
    await press(main());
    use(other);
    expect(ready()).toBe(true);
    await press(main());
    expect(h.sends).toHaveLength(1);
    await close(one);
  });

  it('"New swap" in the other and a second send there: neither transaction is lost', async () => {
    const [one, other] = await two();
    const SECOND = `0x${'cd'.repeat(32)}`;
    use(one);
    await press(main());
    await tell();
    use(other);
    await press(buttons(/^New swap$/)[0]);
    await tell();
    use(one);
    // Also when its page was left and opened again meanwhile.
    await leave();
    root = one.root = createRoot(el);
    await render();
    expect(main()!.textContent).toBe('Waiting for Journear');
    use(other);
    await type('0.004');
    await pass(1000);
    await press(main());
    expect(h.sends).toHaveLength(2);
    await settle(() => h.sends[0]!.resolve(HASH));
    await settle(() => h.sends[1]!.resolve(SECOND));
    await tell();
    await pass(100);
    use(one);
    expect(el.querySelector('#progress a')?.getAttribute('href')).toContain(HASH);
    expect(amountField().value).toBe('0.002');
    use(other);
    expect(el.querySelector('#progress a')?.getAttribute('href')).toContain(SECOND);
    expect(amountField().value).toBe('0.004');
    expect(h.submits.toSorted()).toEqual([HASH, SECOND].toSorted());
    expect(localStorage.length).toBe(2);
    await close(one);
  });

  it('done with it in one: an unsure one ends in the other too', async () => {
    const [one, other] = await two();
    use(one);
    await press(main());
    await settle(() => h.sends[0]!.reject(LOST));
    await tell();
    use(other);
    await press(buttons(/^New swap$/)[0]);
    await tell();
    use(one);
    await pass(1000);
    expect(text()).not.toContain('gone through');
    expect(ready()).toBe(true);
    await close(one);
    use(other);
  });
});

describe('a press while the signed-in user’s wallet is still on its way', () => {
  let windows: { closed: boolean }[];
  const early = {
    prepareApproval: () => {
      const w = { closed: false };
      windows.push(w);
      return { cancel: () => void (w.closed = true) };
    },
  };
  const hana = (s: object) => (h.hana = { client: early, status: 'logging_in', walletLoading: false, addresses: null, supportId: null, error: null, ...s });
  const arrive = (a = A) => {
    hana({ status: 'logged_in', addresses: a });
    return render();
  };
  const ETH = 2_000_000_000_000_000n; // the 0.002 the page opens with
  const open = () => windows.filter((w) => !w.closed).length;
  /** Signed in, the wallet loading, the price there. */
  async function signedIn(start?: { from: string; to: string }) {
    hana({ walletLoading: true });
    await render(start);
    await pass(1000);
  }

  beforeEach(() => {
    windows = [];
  });

  it('works at once, opens the window in the click and goes on by itself, once', async () => {
    await signedIn();
    expect(main()!.textContent).toBe('Swap');
    expect(ready()).toBe(true);
    await press(main());
    await press(main());
    expect(windows).toEqual([{ closed: false }]);
    expect(main()!.textContent).toBe('Getting ready');
    expect(ready()).toBe(false);
    // Nothing is built, and nothing sent, before the real address is known.
    expect(h.builds).toEqual([]);
    await pass(10_000);
    expect(h.sends).toEqual([]);
    await arrive();
    await pass(200);
    expect(h.sends.map((s) => s.what.tx)).toEqual([{ from: A.evm, amount: ETH }]);
    expect(open()).toBe(1);
    await render();
    await settle(() => h.sends[0]!.resolve(HASH));
    await pass(8000);
    expect(h.sends).toHaveLength(1);
    expect(h.submits).toEqual([HASH]);
  });

  it('waits for a slow build, and gives up before the window can no longer be used', async () => {
    for (const [ms, sent] of [[4000, 1], [7000, 0]] as const) {
      Object.assign(h, { heldBuilds: [], sends: [] });
      windows = [];
      await signedIn();
      await press(main());
      await arrive();
      await pass(ms);
      await settle(() => h.heldBuilds![0]!.resolve(0));
      expect(h.sends).toHaveLength(sent);
      expect(open()).toBe(sent);
      if (!sent) {
        expect(text()).toContain('That took too long, so nothing was signed. Press Swap again.');
        await press(main());
        expect(h.sends).toHaveLength(1);
      }
      await leave();
      localStorage.clear();
      page = await openTab();
      mount();
    }
  });

  it('is dropped when the form is edited, also when it is edited back', async () => {
    for (const when of ['before', 'after'] as const) {
      Object.assign(h, { heldBuilds: [], sends: [] });
      windows = [];
      await signedIn();
      await press(main());
      if (when === 'after') await arrive();
      await type('0.003');
      expect(open()).toBe(0);
      await type('0.002');
      if (when === 'before') await arrive();
      await pass(1000);
      await settle(() => h.heldBuilds!.forEach((b) => b.resolve(0)));
      await pass(200);
      expect(h.sends).toEqual([]);
      expect(ready()).toBe(true);
      await leave();
      page = await openTab();
      mount();
    }
  });

  it('is dropped when another token is picked', async () => {
    await signedIn();
    await press(main());
    const to = el.querySelector<HTMLSelectElement>('#to-token')!;
    await act(async () => {
      to.value = 'stellar:XLM';
      to.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(open()).toBe(0);
    await arrive();
    await pass(2000);
    expect(h.sends).toEqual([]);
  });

  it('is dropped when the sign-in fails or the user logs out, and doesn’t come back with the next sign-in', async () => {
    for (const late of [false, true]) {
      h.heldBuilds = [];
      windows = [];
      await signedIn();
      await press(main());
      if (late) await arrive();
      hana({ status: 'logged_out' });
      await render();
      expect(open()).toBe(0);
      expect(text()).toContain('Sign in to swap');
      h.heldBuilds = null;
      await arrive(B);
      await pass(2000);
      expect(h.sends).toEqual([]);
      expect(ready()).toBe(true);
    }
  });

  it('is dropped when the wallet changes to another account’s', async () => {
    h.heldBuilds = [];
    await signedIn();
    await press(main());
    await arrive(A);
    h.heldBuilds = null;
    await arrive(B);
    expect(open()).toBe(0);
    await pass(2000);
    expect(h.sends).toEqual([]);
  });

  it('is dropped when the user leaves the page', async () => {
    await signedIn();
    await press(main());
    await act(async () => root.render(null));
    expect(open()).toBe(0);
    await arrive();
    await pass(2000);
    expect(h.sends).toEqual([]);
  });

  it('stops at what the user has to see first: too little money, or a build that failed', async () => {
    h.chain['base:ETH'] = 1n;
    await signedIn();
    // The balance isn't known before the wallet is.
    h.balances = { ...h.balances, base: { status: 'loading' }, stellar: { status: 'loading' } };
    await render();
    await press(main());
    expect(open()).toBe(1);
    showBalances();
    await arrive();
    expect(open()).toBe(0);
    expect(text()).toContain('You only have');
    await leave();
    page = await openTab();
    mount();
    Object.assign(h, { buildFails: true, chain: { 'base:ETH': 10n ** 18n } });
    showBalances();
    await signedIn();
    await press(main());
    await arrive();
    await pass(1000);
    expect(open()).toBe(0);
    expect(buttons(/^Try again$/)).toHaveLength(1);
    expect(h.sends).toEqual([]);
  });

  it('opens no window for a token that needs an approval first, and shows that button', async () => {
    h.needsApproval = true;
    await signedIn(USDC_SWAP);
    await type('2');
    await pass(1000);
    await press(main());
    expect(windows).toEqual([]);
    expect(main()!.textContent).toBe('Getting ready');
    hana({ status: 'logged_in', addresses: A });
    await render(USDC_SWAP);
    await pass(1000);
    expect(buttons(/^Approve USDC$/)[0]!.disabled).toBe(false);
    expect(main()!.textContent).toBe('Swap');
    h.needsApproval = false;
    await press(buttons(/^Approve USDC$/)[0]);
    await settle(() => h.approvals[0]!.resolve({ hash: HASH, ok: true }));
    await pass(1000);
    expect(h.sends).toEqual([]);
    expect(ready()).toBe(true);
  });

  it('closes the window when the send fails before it was used', async () => {
    await signedIn();
    await press(main());
    await arrive();
    await pass(200);
    expect(open()).toBe(1);
    await settle(() => h.sends[0]!.reject(DECLINED));
    expect(open()).toBe(0);
    await pass(8000);
    expect(h.sends).toHaveLength(1);
  });

  it('bridges the same way', async () => {
    const start = { from: 'stellar:USDC', to: 'base:USDC' };
    h.chain['stellar:USDC'] = 10n ** 9n;
    showBalances();
    await signedIn(start);
    await type('2');
    await pass(1000);
    await press(main());
    expect(windows).toHaveLength(1);
    hana({ status: 'logged_in', addresses: A });
    await render(start);
    await pass(1000);
    expect(h.sends.map((s) => s.what.tx.amount)).toEqual([20_000_000n]);
  });

  it('never uses a price from before the sign-in, and keeps the form and the shown price meanwhile', async () => {
    const wallet = { status: 'logged_in', addresses: A };
    for (const first of [{ walletLoading: true }, wallet]) {
      Object.assign(h, { sends: [], builds: [] });
      windows = [];
      hana({ status: 'logged_out' });
      await render();
      await type('0.003');
      await pass(1000);
      await pass(20 * 60_000);
      const before = h.quotes.length;
      const signedInAt = Date.now();
      hana(first);
      await render();
      expect(ready()).toBe(false);
      await press(main());
      await pass(300);
      expect([windows.length, h.builds.length, h.sends.length]).toEqual([0, 0, 0]);
      expect(text()).toContain('You receive about');
      expect(amountField().value).toBe('0.003');
      await pass(1000);
      expect(h.quotes).toHaveLength(before + 1);
      expect(h.quotes.at(-1)!).toBeGreaterThan(signedInAt);
      expect(ready()).toBe(true);
      await press(main());
      if (first !== wallet) await arrive();
      await pass(200);
      expect(h.sends).toHaveLength(1);
      expect(h.quotes).toHaveLength(before + 1);
      await leave();
      localStorage.clear();
      page = await openTab();
      mount();
    }
  });

  it('says nothing about time when the limit passes just as the press goes on', async () => {
    const { useQueuedPress, PRESS_WAIT_MS } = await import('../src/swap/queuedPress');
    const onLate = vi.fn();
    const send = vi.fn(() => {
      vi.advanceTimersByTime(PRESS_WAIT_MS); // before React has cleared the timer
      return new Promise(() => {});
    });
    let queue: ReturnType<typeof useQueuedPress>['queue'] = () => {};
    const Press = (p: { wallet: string | null; send: typeof send | null }) => {
      ({ queue } = useQueuedPress({ form: 'f', walletLoading: p.wallet === null, blocked: false, onLate, ...p }));
      return null;
    };
    const show = (wallet: string | null, s: typeof send | null) => act(async () => root.render(createElement(Press, { wallet, send: s })));
    await show(null, null);
    await act(async () => queue(early.prepareApproval));
    await show('w', null);
    await show('w', send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(onLate).not.toHaveBeenCalled();
    expect(open()).toBe(1);
  });
});
