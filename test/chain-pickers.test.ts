import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ChainPickers, PICKER_WORDING_NEEDED } from '../src/swap/ChainPickers';
import type { PickedPair } from '../src/swap/flow';
import { DEMO_CHAINS, tokenById } from '../src/tokens';

const baseToStellar: PickedPair = { from: tokenById('base:ETH'), to: tokenById('stellar:USDC') };

function render(props: Partial<Parameters<typeof ChainPickers>[0]> = {}): string {
  return renderToStaticMarkup(createElement(ChainPickers, { pair: baseToStellar, disabled: false, onPick: () => {}, ...props }));
}

/** Each button's text, in order. */
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
/** Each group's aria-label, in order. */
const groups = (html: string) => [...html.matchAll(/role="group" aria-label="([^"]*)"/g)].map((m) => m[1]);

describe('ChainPickers on today’s page (Base and Stellar)', () => {
  it('renders the two-way switch with exactly today’s words', () => {
    const html = render();
    expect(groups(html)).toEqual(['Direction']);
    expect(buttons(html)).toEqual(['Base → Stellar', 'Stellar → Base']);
    expect(html).toContain('aria-pressed="true"');
  });

  it('never shows the wording placeholder, from either side', () => {
    for (const pair of [baseToStellar, { from: tokenById('stellar:USDC'), to: tokenById('base:USDC') }]) {
      const html = render({ pair });
      expect(html).not.toContain('wording needed');
      expect(html).not.toContain(PICKER_WORDING_NEEDED.source);
      expect(html).not.toContain(PICKER_WORDING_NEEDED.destination);
    }
  });

  it('marks the source that is picked, and disables both while a swap is locked in', () => {
    const html = render({ pair: { from: tokenById('stellar:XLM'), to: tokenById('base:ETH') } });
    expect(html).toMatch(/aria-pressed="false"[^>]*>Base → Stellar</);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Stellar → Base</);
    expect(render({ disabled: true }).match(/disabled=""/g)).toHaveLength(2);
  });

  it('flips the direction on the other button, and does nothing on the picked one', () => {
    const onPick = vi.fn();
    const seg = ChainPickers({ pair: baseToStellar, disabled: false, onPick }) as ReactElement<{ children: ReactElement<{ onClick(): void }>[] }>;
    const [base, stellar] = seg.props.children;
    base!.props.onClick();
    expect(onPick).not.toHaveBeenCalled();
    stellar!.props.onClick();
    expect(onPick).toHaveBeenCalledWith({ from: tokenById('stellar:USDC'), to: tokenById('base:ETH') });
  });
});

describe('ChainPickers with more networks (not on the page until the Tech Lead answers)', () => {
  it('shows a source and a destination picker, under the placeholder labels', () => {
    const html = render({ chains: DEMO_CHAINS });
    expect(groups(html)).toEqual([PICKER_WORDING_NEEDED.source, PICKER_WORDING_NEEDED.destination]);
    expect(buttons(html)).toEqual(['Base', 'Stellar', 'Stellar', 'Solana', 'Sui']);
  });
});
