import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HANDED_OFF_ANYWAY, HandOffProblem, handOffProblem } from '../src/swap/HandOff';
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

const render = (t: Tracking) => renderToStaticMarkup(createElement(HandOffProblem, { tracking: t }));
const folded = (text: string) => `<details class="fold"><summary>Details</summary><div class="details"><span>${text}</span></div></details>`;

describe('handing it to Sodax after the send', () => {
  it('Sodax unreachable: a plain line that the funds have left and the status keeps checking, Sodax’s words folded', () => {
    const t = tracking({ status: 'error', message: 'Failed to fetch' });
    expect(handOffProblem(t)).toEqual({ text: `Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`, detail: 'Details: Failed to fetch' });
    expect(HANDED_OFF_ANYWAY).toBe('Your transaction is already sent, so the funds have left this wallet. The page keeps checking.');
    const html = render(t);
    expect(html).toBe(`Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}${folded('Details: Failed to fetch')}`);
  });

  it('Sodax refused it: the same line, its message and code only in the fold', () => {
    const t = tracking({ status: 'done', result: { ok: false, code: '-5', message: 'intent already exists in the relay queue' } });
    const line = handOffProblem(t)!;
    expect(line.text).toBe(`Sodax didn’t take it. ${HANDED_OFF_ANYWAY}`);
    expect(line.text).not.toContain('relay queue');
    expect(line.detail).toBe('Sodax said: intent already exists in the relay queue (code -5)');
    expect(render(t)).toContain(folded('Sodax said: intent already exists in the relay queue (code -5)'));
  });

  it('an error with no message has no fold', () => {
    expect(render(tracking({ status: 'error', message: '' }))).toBe(`Couldn’t reach Sodax. ${HANDED_OFF_ANYWAY}`);
  });

  it('says nothing while it runs, or once Sodax has it', () => {
    expect(render(tracking({ status: 'running' }))).toBe('');
    for (const via of ['backend', 'relay', 'hub'] as const) expect(render(tracking({ status: 'done', result: { ok: true, via } }))).toBe('');
  });
});
