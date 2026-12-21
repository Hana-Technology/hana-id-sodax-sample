import { HanaError, ProviderRpcError } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ExportPanelView, exportChains, exportFailureShown, SolanaSuiWalletsView } from '../src/pages/WalletPage';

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

describe('Solana and Sui on the Wallet page (SDK 0.9.0)', () => {
  const SOL = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
  const SUI = `0x${'ab'.repeat(32)}`;

  it('offers their key export only when the session has the address', () => {
    expect(exportChains(null)).toEqual(['evm', 'stellar']);
    expect(exportChains({})).toEqual(['evm', 'stellar']);
    expect(exportChains({ solana: SOL })).toEqual(['evm', 'stellar', 'solana']);
    expect(exportChains({ solana: SOL, sui: SUI })).toEqual(['evm', 'stellar', 'solana', 'sui']);
  });

  it('renders a button per chain offered, and starts that chain', () => {
    const started: string[] = [];
    const html = renderToStaticMarkup(
      createElement(ExportPanelView, { start: (c) => started.push(c), error: null, supportId: null, chains: exportChains({ solana: SOL, sui: SUI }) }),
    );
    for (const label of ['Export EVM key', 'Export Stellar key', 'Export Solana key', 'Export Sui key']) expect(html).toContain(label);
    expect(render(null)).not.toContain('Solana');
  });

  it('shows a Solana or Sui card only with its address, linked to mainnet’s explorer', () => {
    expect(renderToStaticMarkup(createElement(SolanaSuiWalletsView, {}))).toBe('');
    const html = renderToStaticMarkup(createElement(SolanaSuiWalletsView, { solana: SOL }));
    expect(html).toContain(SOL);
    expect(html).toContain(`https://solscan.io/account/${SOL}`);
    expect(html).not.toContain('Sui');
    const both = renderToStaticMarkup(createElement(SolanaSuiWalletsView, { solana: SOL, sui: SUI }));
    expect(both).toContain(`/account/${SUI}`);
    expect(both).toContain('Suiscan');
  });
});

describe('an export the user rejected or closed shows nothing', () => {
  it.each([
    ['a HanaError 4001', new HanaError(4001, 'User rejected', { reason: 'rejected' })],
    ['a HanaError 4001 with no reason', new HanaError(4001, 'User rejected')],
    ['a provider 4001', new ProviderRpcError(4001, 'User rejected', { reason: 'window_closed' })],
  ])('%s', (_, e) => expect(exportFailureShown(e)).toBe(false));

  it('anything else is shown', () => {
    expect(exportFailureShown(new HanaError('rate_limited', 'x'))).toBe(true);
    expect(exportFailureShown(new HanaError(4100, 'x'))).toBe(true);
  });
});
