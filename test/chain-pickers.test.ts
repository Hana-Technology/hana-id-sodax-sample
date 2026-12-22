import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChainPickers, PICKER_LABELS } from '../src/swap/ChainPickers';
import type { PickedPair } from '../src/swap/flow';
import { USDT_GATE } from '../src/sodax/routes';
import { DEMO_CHAINS, tokenById, type DemoChain } from '../src/sodax/tokens';

const baseToStellar: PickedPair = { from: tokenById('base:ETH'), to: tokenById('stellar:USDC') };

function render(props: Partial<Parameters<typeof ChainPickers>[0]> = {}): string {
  return renderToStaticMarkup(createElement(ChainPickers, { pair: baseToStellar, disabled: false, onPick: () => {}, ...props }));
}

/** Each button's text, in order. */
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
/** Each group's aria-label, in order. */
const groups = (html: string) => [...html.matchAll(/role="group" aria-label="([^"]*)"/g)].map((m) => m[1]);

const TWO: DemoChain[] = ['base', 'stellar'];

describe('ChainPickers with Base and Stellar only (the page before Sonic)', () => {
  it('renders the two-way switch with exactly the old words', () => {
    const html = render({ chains: TWO });
    expect(groups(html)).toEqual(['Direction']);
    expect(buttons(html)).toEqual(['Base → Stellar', 'Stellar → Base']);
    expect(html).toContain('aria-pressed="true"');
  });

  it('never shows the wording placeholder, from either side', () => {
    for (const pair of [baseToStellar, { from: tokenById('stellar:USDC'), to: tokenById('base:USDC') }]) {
      const html = render({ pair, chains: TWO });
      expect(html).not.toContain('wording needed');
    }
  });

  it('marks the source that is picked, and disables both while a swap is locked in', () => {
    const html = render({ pair: { from: tokenById('stellar:XLM'), to: tokenById('base:ETH') }, chains: TWO });
    expect(html).toMatch(/aria-pressed="false"[^>]*>Base → Stellar</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Stellar → Base</);
    expect(render({ disabled: true, chains: TWO }).match(/disabled=""/g)).toHaveLength(2);
  });

  it('flips the direction on the other button, and does nothing on the picked one', () => {
    const onPick = vi.fn();
    const seg = ChainPickers({ pair: baseToStellar, disabled: false, onPick, chains: TWO }) as ReactElement<{ children: ReactElement<{ onClick(): void }>[] }>;
    const [base, stellar] = seg.props.children;
    base!.props.onClick();
    expect(onPick).not.toHaveBeenCalled();
    stellar!.props.onClick();
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('stellar:USDC'), to: tokenById('base:ETH') });
  });
});

describe('ChainPickers on today’s page (Base, Arbitrum, Stellar and Sonic)', () => {
  it('shows a source and a destination picker, labelled “From” and “To”', () => {
    const html = render();
    expect(groups(html)).toEqual([PICKER_LABELS.source, PICKER_LABELS.destination]);
    expect(buttons(html)).toEqual(['Base', 'Arbitrum', 'Stellar', 'Sonic', 'Arbitrum', 'Stellar', 'Sonic']);
    expect(groups(html)).toEqual(['From', 'To']);
    expect(html).not.toContain('wording needed');
  });

  it('lists Sonic as a source with Base, Arbitrum and Stellar as its destinations', () => {
    const html = render({ pair: { from: tokenById('sonic:S'), to: tokenById('base:ETH') } });
    expect(buttons(html)).toEqual(['Base', 'Arbitrum', 'Stellar', 'Sonic', 'Base', 'Arbitrum', 'Stellar']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Sonic</);
  });

  it('lists Arbitrum as a source with Base, Stellar and Sonic as its destinations', () => {
    const html = render({ pair: { from: tokenById('arbitrum:ETH'), to: tokenById('sonic:USDC') } });
    expect(buttons(html)).toEqual(['Base', 'Arbitrum', 'Stellar', 'Sonic', 'Base', 'Stellar', 'Sonic']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Arbitrum</);
  });

  type Seg = ReactElement<{ chains: DemoChain[]; onPick(c: DemoChain): void }>;
  const segs = (pair: PickedPair, onPick: (p: PickedPair) => void, open: string[] = []) =>
    (ChainPickers({ pair, disabled: false, onPick, open }) as ReactElement<{ children: Seg[] }>).props.children;

  it('picking Arbitrum as the source from Base keeps the tokens where Arbitrum has them', () => {
    const onPick = vi.fn();
    const [source] = segs({ from: tokenById('base:USDC'), to: tokenById('sonic:USDC') }, onPick);
    source!.props.onPick('arbitrum');
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('arbitrum:USDC'), to: tokenById('sonic:USDC') });
    // EURC has no Arbitrum counterpart: the gas token instead.
    const [src2] = segs({ from: tokenById('base:EURC'), to: tokenById('stellar:EURC') }, onPick);
    src2!.props.onPick('arbitrum');
    expect(onPick).toHaveBeenLastCalledWith({ from: tokenById('arbitrum:ETH'), to: tokenById('stellar:EURC') });
  });

  it('picking Arbitrum as the destination from Sonic', () => {
    const onPick = vi.fn();
    const [, destination] = segs({ from: tokenById('sonic:USDC'), to: tokenById('base:USDC') }, onPick);
    destination!.props.onPick('arbitrum');
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('sonic:USDC'), to: tokenById('arbitrum:USDC') });
  });

  it('with the USDT bridge open, Base’s USDT goes to USDT on the destination picked (and only USDT)', () => {
    const onPick = vi.fn();
    const [, destination] = segs({ from: tokenById('base:USDT'), to: tokenById('sonic:USDT') }, onPick, [USDT_GATE]);
    expect(destination!.props.chains).toEqual(['arbitrum', 'stellar', 'sonic']);
    destination!.props.onPick('arbitrum');
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('base:USDT'), to: tokenById('arbitrum:USDT') });
    // Stellar has no USDT: picking it falls back to a swap of Base's gas token.
    destination!.props.onPick('stellar');
    expect(onPick).toHaveBeenLastCalledWith({ from: tokenById('base:ETH'), to: tokenById('stellar:XLM') });
  });

  it('renders the same networks whether the USDT bridge is open or not (every pair already has a route)', () => {
    expect(render({ open: [USDT_GATE] })).toBe(render());
  });
});

describe('ChainPickers with a network that isn’t available yet', () => {
  const off = (html: string) => [...html.matchAll(/<button[^>]*disabled=""[^>]*>([^<]*)</g)].map((m) => m[1]);

  it('keeps it in both lists, disabled, and ties the line that names it to both groups', () => {
    const html = render({ closed: ['sonic'] });
    expect(buttons(html)).toEqual(buttons(render()));
    expect(off(html)).toEqual(['Sonic', 'Sonic']);
    expect(html).toContain('Sonic isn’t available yet.');
    expect(html.match(/aria-describedby="closed-chains"/g)).toHaveLength(2);
    expect(render()).not.toContain('closed-chains');
  });

  it('a pick never falls back to it: USDC on Stellar → Sonic, then Base, goes to a network that is open', () => {
    const onPick = vi.fn();
    const el = ChainPickers({ pair: { from: tokenById('stellar:USDC'), to: tokenById('sonic:USDC') }, disabled: false, onPick, closed: ['sonic', 'arbitrum'] });
    (el as ReactElement<{ children: ReactElement<{ onPick(c: DemoChain): void }>[] }>).props.children[0]!.props.onPick('base');
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('base:USDC'), to: tokenById('stellar:USDC') });
  });

  it('with two networks and one of them closed, neither direction can be picked', () => {
    const html = render({ chains: TWO, closed: ['stellar'] });
    expect(off(html)).toEqual(['Base → Stellar', 'Stellar → Base']);
    expect(html).toContain('Stellar isn’t available yet.');
  });
});

describe('ChainPickers with every network (Solana and Sui wait on the Tech Lead)', () => {
  it('shows a source and a destination picker, under the same labels', () => {
    const html = render({ chains: DEMO_CHAINS });
    expect(groups(html)).toEqual([PICKER_LABELS.source, PICKER_LABELS.destination]);
    expect(buttons(html)).toEqual(['Base', 'Arbitrum', 'Stellar', 'Sonic', 'Arbitrum', 'Stellar', 'Sonic', 'Solana', 'Sui']);
  });
});
