import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChainPickers, PICKER_WORDING_NEEDED } from '../src/swap/ChainPickers';
import type { PickedPair } from '../src/swap/flow';
import { DEMO_CHAINS, tokenById, type DemoChain } from '../src/tokens';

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

describe('ChainPickers on today’s page (Base, Stellar and Sonic)', () => {
  it('shows a source and a destination picker (their group labels still wait on the Tech Lead’s wording)', () => {
    const html = render();
    expect(groups(html)).toEqual([PICKER_WORDING_NEEDED.source, PICKER_WORDING_NEEDED.destination]);
    expect(buttons(html)).toEqual(['Base', 'Stellar', 'Sonic', 'Stellar', 'Sonic']);
    // The placeholder is the groups' screen-reader label only: no button shows it.
    expect(buttons(html).join(' ')).not.toContain('wording needed');
  });

  it('lists Sonic as a source with Base and Stellar as its destinations', () => {
    const html = render({ pair: { from: tokenById('sonic:S'), to: tokenById('base:ETH') } });
    expect(buttons(html)).toEqual(['Base', 'Stellar', 'Sonic', 'Base', 'Stellar']);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Sonic</);
  });
});

describe('ChainPickers with every network (Solana and Sui wait on the Tech Lead)', () => {
  it('shows a source and a destination picker, under the placeholder labels', () => {
    const html = render({ chains: DEMO_CHAINS });
    expect(groups(html)).toEqual([PICKER_WORDING_NEEDED.source, PICKER_WORDING_NEEDED.destination]);
    expect(buttons(html)).toEqual(['Base', 'Stellar', 'Sonic', 'Stellar', 'Sonic', 'Solana', 'Sui']);
  });
});
