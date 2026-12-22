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
  /** Set: builds come back for this wallet, whoever asked. */
  builtFor: null as string | null,
  needsApproval: false,
  sends: [] as Pending<Built>[],
  approvals: [] as Pending<unknown>[],
  submits: [] as string[],
  submitFails: false,
  stage: 'pending' as string,
}));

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

const build = (kind: 'swap' | 'bridge') => (a: Args) => {
  h.builds.push({ amount: a.amountIn, at: Date.now(), quoted: a.quoted });
  if (h.buildFails) return new Promise((resolve) => setTimeout(() => resolve({ ok: false, code: 'X', message: 'no route' }), 300));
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
    relayData: { address: `0x${'cc'.repeat(32)}`, payload: '0x' },
  };
  const result = kind === 'swap' ? { ok: true, swap: built } : { ok: true, bridge: built };
  if (!h.heldBuilds) return Promise.resolve(result);
  const held = h.heldBuilds;
  return new Promise((resolve, reject) => held.push({ what: a.amountIn, resolve: () => resolve(result), reject }));
};
const approval = async (a: Args) => (h.needsApproval ? { ok: true, needed: true, tx: { from: a.srcAddress } } : { ok: true, needed: false });
const submit = async (_b: Built, hash: string) => {
  h.submits.push(hash);
  return h.submitFails ? { ok: false, code: '-5', message: 'queue full' } : { ok: true, via: 'backend' };
};
const status = async () => ({ stage: h.stage, source: 'backend', detail: null });
const ownerOf = (b: Built, o: { srcAddress: string; dstAddress: string }) => (b.srcAddress === o.srcAddress && b.dstAddress === o.dstAddress ? null : 'It was built for another wallet.');

vi.mock('../src/sodax/swap', async (original) => ({
  ...(await original<object>()),
  tokenProblems: async () => new Map(),
  quote: async (_pair: unknown, amount: bigint) => {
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
  bridgeLimit: async () => ({ ok: true, limit: { amount: 10n ** 12n, decimals: 6, type: 'DEPOSIT_LIMIT' } }),
  checkBridgeApproval: approval,
  buildBridge: build('bridge'),
  checkBridgeBuiltFor: ownerOf,
  isBridgeStale: (b: { builtAt: number }) => Date.now() - b.builtAt > 120_000,
  submitBridge: submit,
  bridgeStatus: status,
}));

const { SodaxPage } = await import('../src/pages/SodaxPage');
const { forget } = await import('../src/swap/sent');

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
const render = (start?: { from: string; to: string }) => act(async () => root.render(createElement(SodaxPage, start ? { start } : {})));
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

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  for (const a of [A, B]) forget(`hana|${a.evm}|${a.stellar}`);
  Object.assign(h, {
    view: { demo, known: true },
    chain: { 'base:ETH': 10n ** 18n, 'base:USDC': 10n ** 9n, 'stellar:USDC': 500n },
    refreshes: 0,
    quotes: [],
    builds: [],
    heldBuilds: null,
    buildFails: false,
    builtFor: null,
    needsApproval: false,
    sends: [],
    approvals: [],
    submits: [],
    submitFails: false,
    stage: 'pending',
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
      forget(`hana|${A.evm}|${A.stellar}`);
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
      forget(`hana|${A.evm}|${A.stellar}`);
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
      forget(`hana|${A.evm}|${A.stellar}`);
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
