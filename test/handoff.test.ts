import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HANDED_OFF_ANYWAY, HandOffText, handOffLine } from '../src/swap/HandOff';
import type { Tracking } from '../src/swap/tracker';

const tracking = (submit: Tracking['submit']): Tracking => ({
  flow: 'swap',
  srcTxHash: '0xabc',
  startedAt: 0,
  submit,
  progress: null,
  deliveryTxHash: null,
  baseline: 0n,
  received: null,
  phase: 'watching',
});

const render = (t: Tracking | null, isBridge = false) => renderToStaticMarkup(createElement(HandOffText, { tracking: t, isBridge }));

describe('"Hand it to Sodax" after the send', () => {
  it('Sodax unreachable: a plain line that the funds have left and the status keeps checking, Sodax’s words in small print', () => {
    const t = tracking({ status: 'error', message: 'Failed to fetch' });
    expect(handOffLine(t, false)).toEqual({ text: `Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`, detail: 'Details: Failed to fetch' });
    expect(HANDED_OFF_ANYWAY).toBe('Your transaction is already sent, so the funds have left this wallet. The status below keeps checking.');
    const html = render(t);
    expect(html).toBe(`Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}<div class="details"><span>Details: Failed to fetch</span></div>`);
  });

  it('Sodax refused it: the same line, its message and code only in the small print', () => {
    const t = tracking({ status: 'done', result: { ok: false, code: '-5', message: 'intent already exists in the relay queue' } });
    const line = handOffLine(t, true);
    expect(line.text).toBe(`Sodax didn’t take it. ${HANDED_OFF_ANYWAY}`);
    expect(line.text).not.toContain('relay queue');
    expect(line.detail).toBe('Sodax said: intent already exists in the relay queue (code -5)');
    expect(render(t, true)).toContain('<div class="details"><span>Sodax said: intent already exists in the relay queue (code -5)</span></div>');
  });

  it('an error with no message has no small print', () => {
    expect(render(tracking({ status: 'error', message: '' }))).toBe(`Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`);
  });

  it('keeps the other states as they were', () => {
    expect(render(null)).toBe('Sodax’s relay takes the sent transaction to its hub.');
    expect(render(tracking({ status: 'running' }))).toBe('Submitting to Sodax…');
    expect(render(tracking({ status: 'done', result: { ok: true, via: 'backend' } }))).toBe('Sodax’s backend took it (it relays and asks the solver).');
    expect(render(tracking({ status: 'done', result: { ok: true, via: 'backend' } }), true)).toBe('Sodax’s backend took it and relays it to the hub.');
    expect(render(tracking({ status: 'done', result: { ok: true, via: 'relay' } }))).toBe('Relayed from this page (Sodax’s backend didn’t take it).');
  });
});
