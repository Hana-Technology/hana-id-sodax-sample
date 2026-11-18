import { HanaError } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExportPanelView } from '../src/pages/WalletPage';

const render = (error: unknown) => renderToStaticMarkup(createElement(ExportPanelView, { start: () => undefined, error, supportId: 'HANA-ABCD-EFGH' }));

describe('the Wallet page’s "Export private key"', () => {
  it('states the limit up front (Journear’s export window is where a limit usually shows)', () => {
    const html = render(null);
    expect(html).toContain('Each wallet can export at most 3 times an hour.');
    expect(html).not.toContain('data-tone');
  });

  it('a rate_limited export says what the limit is, not "busy"', () => {
    const html = render(new HanaError('rate_limited', 'Too many requests, try again later'));
    expect(html).toContain('<strong>The key wasn’t exported.</strong> Key exports are limited to 3 an hour for each wallet. Please try again later: it can take up to an hour.');
    expect(html).toContain('data-tone="warn"');
    expect(html).not.toContain('The demo is busy');
  });

  it('with a retry time, says when', () => {
    expect(render(new HanaError('rate_limited', 'x', { retryAfterS: 1200 }))).toContain('Please try again in about 20 minutes.');
  });

  it('an outage still reads as busy, and anything else as before', () => {
    expect(render(new HanaError('api_unavailable', 'x'))).toContain('The demo is busy right now.');
    expect(render(new HanaError('busy', 'An export is already running'))).toContain('Journear Passport is finishing something else for this wallet.');
  });
});
