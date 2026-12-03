import { HanaProvider } from '@hana-id/react';
import { DEMO_CHECK_IN, DEMO_CHECK_IN_CALLDATA } from '@hana-id/core';
import { HanaSponsorError, type SponsorshipStatus } from '@hana-id/web';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CHECK_IN_CHAIN_ID, type CheckInTarget, type SponsorClient, checkInOffer, checkInTarget, sendCheckIn } from '../src/hana/sponsor';
import { CheckInPanel, CheckInPanelView } from '../src/pages/CheckInPanel';

const TARGET: CheckInTarget = { chainId: 84532, to: '0xa84BBd91a395ae028eE2890DcA0e20570C1Aa39e', data: '0x183ff085' };

function fakeClient(o: { chains?: number[]; status?: SponsorshipStatus | Error; ready?: Promise<unknown> } = {}) {
  const sponsorship = vi.fn(async () => {
    if (o.status instanceof Error) throw o.status;
    return o.status ?? { available: true };
  });
  const sendSponsored = vi.fn(async () => ({ transactionHash: `0x${'ab'.repeat(32)}` as `0x${string}`, status: 'executed' as const }));
  const client: SponsorClient = { ready: o.ready ?? Promise.resolve(), evm: { sponsoredChains: o.chains ?? [84532], sponsorship, sendSponsored } };
  return { client, sponsorship, sendSponsored };
}

describe('the check-in gate (shown only when Journear offers free network fees here)', () => {
  it('sandbox-dev today: no sponsored chain, so hidden, without asking Journear', async () => {
    const { client, sponsorship } = fakeClient({ chains: [] });
    expect(await checkInOffer(client, true, 84532, TARGET)).toBeNull();
    expect(sponsorship).not.toHaveBeenCalled();
  });

  it('signed out: hidden', async () => {
    const { client, sponsorship } = fakeClient();
    expect(await checkInOffer(client, false, 84532, TARGET)).toBeNull();
    expect(sponsorship).not.toHaveBeenCalled();
  });

  it('a client that never got ready: hidden', async () => {
    const { client } = fakeClient({ ready: Promise.reject(new Error('vault_unavailable')) });
    expect(await checkInOffer(client, true, 84532, TARGET)).toBeNull();
  });

  it('not available for this app now: hidden', async () => {
    for (const reason of ['app_not_sponsored', 'budget_exhausted', 'paused']) {
      const { client } = fakeClient({ status: { available: false, reason } });
      expect(await checkInOffer(client, true, 84532, TARGET)).toBeNull();
    }
  });

  it('the check failed: hidden', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { client } = fakeClient({ status: new HanaSponsorError('api_unavailable', 'down') });
    expect(await checkInOffer(client, true, 84532, TARGET)).toBeNull();
    warn.mockRestore();
  });

  it('available, but no check-in contract on the chain: hidden, without asking Journear', async () => {
    const { client, sponsorship } = fakeClient();
    expect(await checkInOffer(client, true, 84532, null)).toBeNull();
    expect(sponsorship).not.toHaveBeenCalled();
  });

  it('all of them: shown', async () => {
    const { client, sponsorship } = fakeClient();
    expect(await checkInOffer(client, true, 84532, TARGET)).toEqual(TARGET);
    expect(sponsorship).toHaveBeenCalledWith(84532);
  });

  it('Base Sepolia has no pinned check-in yet (only the local test chain does), so the default gate hides it there', async () => {
    expect(CHECK_IN_CHAIN_ID).toBe(84532);
    expect(checkInTarget(84532)).toBeNull();
    expect(checkInTarget(31337)).toEqual({ chainId: 31337, to: DEMO_CHECK_IN[31337]!.address, data: DEMO_CHECK_IN_CALLDATA });
    expect(await checkInOffer(fakeClient().client, true)).toBeNull();
  });

  it('sends one call, value 0, in the same tick as the click', () => {
    const { client, sendSponsored } = fakeClient();
    void sendCheckIn(client, TARGET);
    expect(sendSponsored).toHaveBeenCalledWith({ chainId: 84532, calls: [{ to: TARGET.to, data: '0x183ff085' }] });
  });
});

describe('the check-in panel', () => {
  const idle = { status: 'idle' } as const;

  it('renders nothing without an offer, so the Sign page is as before', () => {
    expect(renderToStaticMarkup(createElement(CheckInPanelView, { offer: null, state: idle, onCheckIn: () => {} }))).toBe('');
    // Inside the real provider (server render, where no offer can exist yet): no markup at all.
    const html = renderToStaticMarkup(createElement(HanaProvider, { config: { publishableKey: 'pk_test_example', environment: 'sandbox-dev' } }, createElement(CheckInPanel)));
    expect(html).not.toContain('check-in');
    expect(html).not.toContain('network fee');
  });

  it('with an offer: plain words and one button', () => {
    const html = renderToStaticMarkup(createElement(CheckInPanelView, { offer: TARGET, state: idle, onCheckIn: () => {} }));
    expect(html).toContain('Check in with no network fee');
    expect(html).toContain('Journear pays the network fee, so this is free for you.');
    expect(html).toContain('>Check in</button>');
    // What the user reads (the panel's body; the code beside it is for developers).
    expect(html.split('<div class="panel-code">')[0]).not.toMatch(/\bgas\b|sponsor|relayer/iu);
  });

  it('done: a link to the transaction', () => {
    const hash = `0x${'ab'.repeat(32)}` as const;
    const html = renderToStaticMarkup(createElement(CheckInPanelView, { offer: TARGET, state: { status: 'done', value: { transactionHash: hash, status: 'executed' } }, onCheckIn: () => {} }));
    expect(html).toContain('Checked in.');
    expect(html).toContain(`https://sepolia.basescan.org/tx/${hash}`);
  });

  it('a refusal shows the SDK’s sentence', () => {
    const error = new HanaSponsorError(4100, 'x', { reason: 'delegated_elsewhere' });
    const html = renderToStaticMarkup(
      createElement(HanaProvider, { config: { publishableKey: 'pk_test_example', environment: 'sandbox-dev' } }, createElement(CheckInPanelView, { offer: TARGET, state: { status: 'error', error }, onCheckIn: () => {} })),
    );
    expect(html).toContain('Your account was set up by another wallet app, so Journear can’t pay network fees for it. Nothing was sent.');
  });
});
