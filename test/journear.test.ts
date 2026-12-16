import { HanaError } from '@hana-id/web';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STATUS, statusChip } from '../src/App';
import { describeError } from '../src/hana/errors';
import { BRAND } from '../src/journear/brand';
import { StatusChip } from '../src/journear/StatusChip';
import { signInSteps } from '../src/pages/ConnectPage';
import { ErrorNoticeView } from '../src/ui/Notice';

// Journear Passport's own elements on the partner page (src/journear/): what they render, that their styles stay
// scoped, and that their colours pass WCAG AA in both schemes.

describe('the names', () => {
  it('are the product’s new names', () => {
    expect(BRAND).toEqual({ company: 'Journear', product: 'Journear Passport', home: 'Passport Home', });
  });
});

describe('sign-in progress steps', () => {
  it('opens with the window, then lists the stages with the last in progress', () => {
    expect(signInSteps([])).toEqual([{ key: 'opening', label: 'Opening the Journear window', state: 'now' }]);
    expect(signInSteps(['popup_connected', 'google', 'odd_stage'])).toEqual([
      { key: 'popup_connected', label: 'Journear window open', state: 'done' },
      { key: 'google', label: 'Signing in with Google', state: 'done' },
      { key: 'odd_stage', label: 'odd_stage', state: 'now' },
    ]);
  });

  it('words SDK 0.7.0’s instant sign-in steps in Journear’s own words', () => {
    expect(signInSteps(['chain', 'wallet_found']).map((s) => s.label)).toEqual(['Preparing your wallet on NEAR testnet', 'Loading your wallet']);
    expect(signInSteps(['chain', 'wallet_new']).map((s) => s.label)).toEqual(['Preparing your wallet on NEAR testnet', 'Creating your wallet']);
  });

  it('words SDK 0.8.0’s passkey step as the guide suggests', () => {
    expect(signInSteps(['popup_connected', 'passkey']).map((s) => s.label)).toEqual(['Journear window open', 'Use your passkey']);
  });

});

describe('the session chip', () => {
  it('is a Journear badge in its own scope, with the tone for each status', () => {
    const html = renderToStaticMarkup(createElement(StatusChip, { label: 'Signed in', tone: 'good' }));
    expect(html).toBe(
      '<span class="jp-scope jp-chip"><span class="jp-badge jp-badge-success" data-tone="good" role="status"><span class="dot" aria-hidden="true"></span>Signed in</span></span>',
    );
    const cls = (tone: 'idle' | 'busy' | 'good' | 'bad') => renderToStaticMarkup(createElement(StatusChip, { label: 'x', tone })).match(/<span class="(jp-badge[^"]*)"/)![1];
    expect([cls('idle'), cls('busy'), cls('bad')]).toEqual(['jp-badge', 'jp-badge jp-badge-info', 'jp-badge jp-badge-danger']);
  });

  it('names Journear, not Hana, in its labels', () => {
    expect(STATUS.unlocking.label).toBe('Starting Journear');
    expect(STATUS.error.label).toBe('Journear unavailable');
    expect(Object.values(STATUS).map((s) => s.label).join(' ')).not.toMatch(/Hana/);
  });

  it('says signed in, still busy, while the wallet loads (SDK 0.7.0 walletLoading)', () => {
    expect(statusChip('logging_in', false)).toEqual({ label: 'Signing in', tone: 'busy' });
    expect(statusChip('logging_in', true)).toEqual({ label: 'Signed in', tone: 'busy' });
    expect(statusChip('logged_in', false)).toEqual({ label: 'Signed in', tone: 'good' });
    // walletLoading is only ever true while logging_in; any other status keeps its own chip.
    expect(statusChip('logged_out', true)).toEqual(STATUS.logged_out);
  });
});

describe('notices: Journear’s look only where asked', () => {
  const info = describeError(new HanaError('popup_blocked', 'x'));

  it('draws a Journear alert with a Journear copy button when asked', () => {
    const html = renderToStaticMarkup(createElement(ErrorNoticeView, { info, title: 'Sign-in didn’t finish.', supportId: null, look: 'journear' }));
    expect(html).toMatch(/^<div class="jp-alert jp-alert-danger" role="alert">/);
    expect(html).toContain('<strong>Sign-in didn’t finish.</strong> Your browser blocked the Journear Passport window. Allow pop-ups for this site and try again.');
    expect(html).toContain('class="jp-btn jp-btn-secondary jp-btn-sm"');
    expect(html).not.toContain('class="notice"');
  });

  it('keeps the partner’s own notice everywhere else', () => {
    const html = renderToStaticMarkup(createElement(ErrorNoticeView, { info, title: 'Not signed.', supportId: null }));
    expect(html).toMatch(/^<div class="notice" data-tone="error" role="alert">/);
    expect(html).toContain('class="copy"');
    expect(html).not.toContain('jp-');
  });
});

// ---------- The stylesheet: scoped, and AA in both schemes ----------

const css = readFileSync(new URL('../src/journear/journear.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const pageCss = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/** Every selector list of a style rule (not @media/@keyframes headers, not keyframe steps). */
function selectors(text: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const sel = m[1]!.trim();
    if (sel.startsWith('@') || /^(from|to|\d+%)$/.test(sel)) continue;
    // Split on the commas between selectors, not those inside :is(…).
    let depth = 0;
    let cur = '';
    for (const ch of sel) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    out.push(cur.trim());
  }
  return out;
}

describe('journear.css stays inside .jp-scope', () => {
  it('scopes every rule to .jp-scope', () => {
    const sels = selectors(css);
    expect(sels.length).toBeGreaterThan(20);
    for (const s of sels) expect(s, s).toMatch(/^(\.jp-scope\b|:root(:not\(\[data-theme='light'\]\)|\[data-theme='dark'\]) \.jp-scope$)/);
  });

  it('reads only --jp-* variables, and the partner’s stylesheet none of them', () => {
    const used = [...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(0);
    for (const v of used) expect(v).toMatch(/^--jp-/);
    expect(pageCss).not.toMatch(/--jp-|\.jp-/);
  });

  it('names its keyframes jp-*', () => {
    for (const m of css.matchAll(/@keyframes ([\w-]+)/g)) expect(m[1]).toMatch(/^jp-/);
  });
});

/** The custom properties of one block, var() references resolved against the light block. */
function tokens(block: string, base: Record<string, string> = {}): Record<string, string> {
  const own: Record<string, string> = { ...base };
  for (const m of block.matchAll(/(--jp-[\w-]+):\s*([^;]+);/g)) own[m[1]!] = m[2]!.trim();
  const resolve = (v: string, depth = 0): string => {
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref && depth < 5 ? resolve(own[ref[1]!]!, depth + 1) : v;
  };
  return Object.fromEntries(Object.entries(own).map(([k, v]) => [k, resolve(v)]));
}

function blockAfter(header: string): string {
  const i = css.indexOf(header);
  expect(i, header).toBeGreaterThanOrEqual(0);
  const start = css.indexOf('{', i) + 1;
  return css.slice(start, css.indexOf('}', start));
}

function luminance(hex: string): number {
  const n = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

// [text, background, minimum]: every pair the Journear elements draw (text at 4.5:1; the mark and borders aren't text).
const PAIRS: [string, string, number][] = [
  ['--jp-fg', '--jp-surface', 4.5], // secondary buttons
  ['--jp-fg', '--jp-bg-subtle', 4.5], // hovered secondary button
  ['--jp-fg-muted', '--jp-bg-subtle', 4.5], // the "Signed out" chip
  ['--jp-info', '--jp-info-bg', 4.5], // chip and alert icons and titles
  ['--jp-success', '--jp-success-bg', 4.5],
  ['--jp-danger', '--jp-danger-bg', 4.5],
  ['--jp-warning', '--jp-warning-bg', 4.5],
  ['--jp-fg', '--jp-info-bg', 4.5], // alert body text
  ['--jp-fg', '--jp-danger-bg', 4.5],
  ['--jp-fg', '--jp-warning-bg', 4.5],
  ['--jp-fg', '--jp-success-bg', 4.5],
  ['--jp-fg-muted', '--jp-danger-bg', 4.5], // an alert's details line
  ['--jp-fg-muted', '--jp-warning-bg', 4.5],
];

describe('journear.css colours pass WCAG AA', () => {
  const light = tokens(blockAfter('.jp-scope {'));
  const darkMedia = tokens(blockAfter(":root:not([data-theme='light']) .jp-scope {"), light);
  const darkForced = tokens(blockAfter(":root[data-theme='dark'] .jp-scope {"), light);

  it('declares the same dark values for the system setting and the page’s switch', () => {
    expect(darkMedia).toEqual(darkForced);
  });

  for (const [name, t] of [
    ['light', light],
    ['dark', darkMedia],
  ] as const) {
    it(`in the ${name} scheme`, () => {
      for (const [fg, bg, min] of PAIRS) {
        const ratio = contrast(t[fg]!, t[bg]!);
        expect(ratio, `${fg} on ${bg}: ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
      }
    });
  }
});
