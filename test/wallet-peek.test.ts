// @vitest-environment happy-dom
import type { UnconfirmedAddress, UnconfirmedAddresses } from '@hana-id/web';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tokensOn } from '../src/sodax/tokens';

const reads = { base: vi.fn(), arbitrum: vi.fn(), sonic: vi.fn(), stellar: vi.fn() };
vi.mock('../src/balances/base', () => ({
  readBaseBalances: (a: string) => reads.base(a),
  readArbitrumBalances: (a: string) => reads.arbitrum(a),
  readSonicBalances: (a: string) => reads.sonic(a),
}));
vi.mock('../src/balances/stellar', () => ({ readStellarAccount: (a: string) => reads.stellar(a) }));
const { peekOf, WalletPeek } = await import('../src/balances/WalletPeek');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EVM = `0x${'ab'.repeat(20)}`;
const STELLAR = `GDQP2${'A'.repeat(47)}7XKA`;
const early = (chain: 'evm' | 'stellar', display: string, full: string) =>
  ({ chain, status: 'unconfirmed', display, readOnlyAddress: full, toString: () => display }) as unknown as UnconfirmedAddress;
const EARLY: UnconfirmedAddresses = { evm: early('evm', '0xabab…abab', EVM), stellar: early('stellar', 'GDQP2…7XKA', STELLAR) };
const ETH = tokensOn('base').find((t) => t.symbol === 'ETH')!;
const S = tokensOn('sonic').find((t) => t.symbol === 'S')!;

let root: Root;
let box: HTMLElement;
const show = (peek: NonNullable<ReturnType<typeof peekOf>>) => act(async () => root.render(createElement(WalletPeek, { peek })));

beforeEach(() => {
  for (const r of Object.values(reads)) r.mockReset();
  reads.base.mockResolvedValue({ amounts: new Map([[ETH.id, 2_000_000_000_000_000n]]) });
  reads.arbitrum.mockResolvedValue({ amounts: new Map() });
  reads.sonic.mockResolvedValue({ amounts: new Map([[S.id, 3n * 10n ** 18n]]) });
  reads.stellar.mockResolvedValue({ balances: new Map() });
  box = document.createElement('div');
  root = createRoot(box);
});
afterEach(() => act(async () => root.unmount()));

describe('the wallet on the Connect page', () => {
  it('has nothing to show signed out, or when no address it knows came early', () => {
    expect(peekOf(null, null)).toBeNull();
    expect(peekOf(null, {})).toBeNull();
  });

  it('shows an early wallet by its short form only, dimmed with nothing that looks like loading, and offers nothing to copy', async () => {
    await show(peekOf(null, EARLY)!);
    expect(box.textContent).toContain('0xabab…abab');
    expect(box.querySelector('.spin, [aria-label]:not(section)')).toBeNull();
    expect(box.textContent).not.toMatch(/loading/i);
    expect(box.textContent).toContain('0.002 ETH');
    expect(box.textContent).toContain('3 S');
    expect(box.innerHTML).not.toContain(EVM);
    expect(box.innerHTML).not.toContain(STELLAR);
    expect(box.querySelectorAll('button, a, input, [title]')).toHaveLength(0);
    expect(box.querySelector('.wallet-peek')!.getAttribute('data-confirmed')).toBe('false');
    expect(reads.base).toHaveBeenCalledExactlyOnceWith(EVM);
    expect(reads.stellar).toHaveBeenCalledExactlyOnceWith(STELLAR);
  });

  it('keeps what it read when the sign-in ends with the same wallet', async () => {
    await show(peekOf(null, EARLY)!);
    await show(peekOf({ evm: EVM, stellar: STELLAR }, null)!);
    expect(box.querySelector('.wallet-peek')!.getAttribute('data-confirmed')).toBe('true');
    expect(box.textContent).toContain('0.002 ETH');
    for (const r of Object.values(reads)) expect(r).toHaveBeenCalledTimes(1);
  });

  it('drops the amounts at once when the wallet turns out to be another one', async () => {
    await show(peekOf(null, EARLY)!);
    reads.base.mockReturnValue(new Promise(() => {}));
    await show(peekOf({ evm: `0x${'cd'.repeat(20)}`, stellar: STELLAR }, null)!);
    expect(box.textContent).not.toContain('0.002 ETH');
  });

  it('shows the same short addresses before and after the sign-in ends', () => {
    const after = peekOf({ evm: EVM, stellar: STELLAR }, null)!;
    expect([after.evm!.display, after.stellar!.display]).toEqual([EARLY.evm!.display, EARLY.stellar!.display]);
  });

  it('reads nothing twice when only one address came early', async () => {
    await show(peekOf(null, { evm: EARLY.evm! })!);
    await show(peekOf({ evm: EVM, stellar: STELLAR }, null)!);
    expect(box.textContent).toContain('0.002 ETH');
    for (const f of Object.values(reads)) expect(f).toHaveBeenCalledTimes(1);
  });

  it('works with one chain only, and reads no other', async () => {
    await show(peekOf(null, { stellar: EARLY.stellar! })!);
    expect(box.textContent).toContain('GDQP2…7XKA');
    expect(box.textContent).toContain('Empty');
    expect(reads.base).not.toHaveBeenCalled();
  });

  it('shows each chain as it answers, and says when one did not', async () => {
    reads.sonic.mockRejectedValue(new Error('down'));
    await show(peekOf(null, EARLY)!);
    expect(box.textContent).toContain('0.002 ETH');
    expect(box.textContent).toContain('Couldn’t load every balance.');
  });
});
