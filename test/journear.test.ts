import { HanaError } from '@hana-id/web';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STATUS } from '../src/App';
import { describeError } from '../src/hana/errors';
import { BRAND, MARK_MIN_SIZE } from '../src/journear/brand';
import { JournearMark } from '../src/journear/Mark';
import { SignInChooser, SignInProgress } from '../src/journear/SignIn';
import { StatusChip } from '../src/journear/StatusChip';
import { signInSteps } from '../src/pages/ConnectPage';
import { ErrorNoticeView } from '../src/ui/Notice';

// Journear Passport's own elements on the partner page (src/journear/): what they render, that their styles stay
// scoped, and that their colours pass WCAG AA in both schemes.

const noop = () => {};
const count = (html: string, s: string) => html.split(s).length - 1;

function chooser(over: Partial<Parameters<typeof SignInChooser>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(SignInChooser, {
      notice: createElement('p', { className: 'sub' }, 'Pick a sign-in method.'),
      emailHint: '',
      onEmailHintChange: noop,
      onGoogle: noop,
      onEmail: noop,
      disabled: false,
      ...over,
    }),
  );
}

describe('the names', () => {
  it('are the product’s new names', () => {
    expect(BRAND).toEqual({ company: 'Journear', product: 'Journear Passport', home: 'Passport Home', badge: 'Secured by Journear Passport' });
  });
});

describe('the sign-in entry', () => {
  it('sits in its own Journear scope with the footer badge and the mark', () => {
    const html = chooser();
    expect(html.startsWith('<div class="jp-scope">')).toBe(true);
    expect(html).toContain('aria-label="Sign in with Journear Passport"');
    expect(html).toContain('<footer class="jp-secured">');
    expect(html).toContain('<span>Secured by Journear Passport</span>');
    expect(html).toContain('class="jp-mark"');
  });

  it('has one primary: Google, then "or", then the email option', () => {
    const html = chooser();
    expect(count(html, 'jp-provider primary')).toBe(1);
    expect(count(html, 'jp-btn-primary')).toBe(0);
    const google = html.indexOf('Continue with Google');
    const or = html.indexOf('class="jp-or"');
    const email = html.indexOf('Continue with email');
    expect(google).toBeGreaterThan(0);
    expect(or).toBeGreaterThan(google);
    expect(email).toBeGreaterThan(or);
    expect(html).toMatch(/class="jp-btn jp-btn-secondary jp-btn-lg jp-btn-block"[^>]*>Continue with email/);
  });

  it('labels the email field above, marks it optional, and puts the hint below', () => {
    const html = chooser({ emailHint: 'ada@example.com' });
    const label = html.indexOf('<label class="jp-label" for="email-hint">');
    const input = html.indexOf('id="email-hint"');
    const hint = html.indexOf('id="email-hint-help"');
    expect(label).toBeGreaterThan(0);
    expect(input).toBeGreaterThan(label);
    expect(hint).toBeGreaterThan(input);
    expect(html).toContain('<span class="opt">(optional)</span>');
    expect(html).toContain('aria-describedby="email-hint-help"');
    expect(html).toContain('value="ada@example.com"');
    expect(html).toContain('Journear fills it in for you in its window.');
  });

  it('disables both ways in when Journear can’t start, and shows the notice and the error it is given', () => {
    const html = chooser({
      disabled: true,
      notice: createElement('p', null, 'NOTICE'),
      error: createElement('p', null, 'ERROR'),
    });
    expect(count(html, 'disabled=""')).toBe(2);
    expect(html.indexOf('NOTICE')).toBeLessThan(html.indexOf('Continue with Google'));
    expect(html.indexOf('ERROR')).toBeGreaterThan(html.indexOf('Continue with email'));
    expect(html.indexOf('ERROR')).toBeLessThan(html.indexOf('Secured by'));
  });
});

describe('sign-in progress', () => {
  it('opens with the window, then lists the stages with the last in progress', () => {
    expect(signInSteps([])).toEqual([{ key: 'opening', label: 'Opening the Journear window', state: 'now' }]);
    expect(signInSteps(['popup_connected', 'google', 'odd_stage'])).toEqual([
      { key: 'popup_connected', label: 'Journear window open', state: 'done' },
      { key: 'google', label: 'Signing in with Google', state: 'done' },
      { key: 'odd_stage', label: 'odd_stage', state: 'now' },
    ]);
  });

  it('shows the steps, a spinner for the current one, a secondary Cancel and the footer badge', () => {
    const html = renderToStaticMarkup(createElement(SignInProgress, { steps: signInSteps(['popup_connected', 'token']), onCancel: noop }));
    expect(html).toContain('aria-label="Signing in with Journear Passport"');
    expect(html).toContain('<li data-state="done">');
    expect(count(html, 'class="jp-spinner"')).toBe(1);
    expect(html).toContain('(in progress)');
    expect(html).toMatch(/class="jp-btn jp-btn-secondary jp-btn-block"[^>]*>Cancel sign-in/);
    expect(html).toContain('Secured by Journear Passport');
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
});

describe('notices: Journear’s look only where asked', () => {
  const info = describeError(new HanaError('popup_blocked', 'x'));

  it('draws a Journear alert with a Journear copy button inside the sign-in card', () => {
    const html = renderToStaticMarkup(createElement(ErrorNoticeView, { info, title: 'Sign-in didn’t finish.', supportId: null, look: 'journear' }));
    expect(html).toMatch(/^<div class="jp-alert jp-alert-danger" role="alert">/);
    expect(html).toContain('<strong>Sign-in didn’t finish.</strong> The browser blocked the Journear window.');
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

describe('the mark', () => {
  it('is never drawn under 20 px, takes the brand colours from tokens, and is decorative unless labelled', () => {
    const small = renderToStaticMarkup(createElement(JournearMark, { size: 12 }));
    expect(small).toContain(`height="${MARK_MIN_SIZE}"`);
    expect(small).toContain('width="21"');
    expect(small).toContain('aria-hidden="true"');
    expect(small).toContain('stroke="var(--jp-primary)"');
    expect(small).toContain('stroke="var(--jp-accent)"');
    expect(small).not.toMatch(/#[0-9a-f]{3,6}/i);
    const labelled = renderToStaticMarkup(createElement(JournearMark, { size: 32, label: 'Journear Passport' }));
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain('aria-label="Journear Passport"');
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
    expect(sels.length).toBeGreaterThan(40);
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
  ['--jp-fg', '--jp-surface', 4.5], // card text, labels, secondary buttons
  ['--jp-fg-muted', '--jp-surface', 4.5], // the sub line, hints, "or", "(optional)", the footer badge
  ['--jp-on-primary', '--jp-primary', 4.5], // the Google provider
  ['--jp-on-primary', '--jp-primary-hover', 4.5],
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
