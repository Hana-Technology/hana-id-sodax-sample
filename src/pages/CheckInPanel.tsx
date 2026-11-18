// "Check in with no network fee": the Sign page's gas-free example (src/hana/sponsor.ts). It renders nothing unless
// Journear offers free network fees to this app on Base Sepolia right now, so where Journear doesn't (sandbox-dev today)
// the Sign page is exactly as it was.
import { useHana } from '@hana-id/react';
import type { SendSponsoredResult } from '@hana-id/web';
import { ArrowSquareOut, CheckCircle, Signature } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { BASE_SEPOLIA } from '../hana/config';
import { type CheckInTarget, checkInOffer, sendCheckIn } from '../hana/sponsor';
import { ErrorNotice } from '../ui/Notice';
import { Panel } from '../ui/Panel';
import { type ActionState, useAction } from '../ui/useAction';

const CHECK_IN_CODE = `
// Before the click: is it free for this app right now?
await hana.ready; // sponsoredChains arrive with ready
const { available } = await hana.evm.sponsorship(84532);

// In the click, no await before it: Journear's window
// opens, the user approves, Journear pays the fee.
const { transactionHash } = await hana.evm.sendSponsored({
  chainId: 84532,
  calls: [{ to: CONTRACT, data: '0x183ff085' }], // checkIn()
});

// On a refusal, show error.userMessage to the user.`;

export function CheckInPanel() {
  const { status, client } = useHana();
  const [offer, setOffer] = useState<CheckInTarget | null>(null);
  const action = useAction<SendSponsoredResult>();

  useEffect(() => {
    let live = true;
    setOffer(null);
    if (client) void checkInOffer(client, status === 'logged_in').then((o) => live && setOffer(o));
    return () => {
      live = false;
    };
  }, [client, status]);

  return <CheckInPanelView offer={offer} state={action.state} onCheckIn={() => client && offer && action.run(sendCheckIn(client, offer))} />;
}

/** The panel for an offer, or nothing without one. */
export function CheckInPanelView({ offer, state, onCheckIn }: { offer: CheckInTarget | null; state: ActionState<SendSponsoredResult>; onCheckIn: () => void }) {
  if (offer === null) return null;
  return (
    <Panel id="check-in" title="Check in with no network fee" code={CHECK_IN_CODE} codeTitle="hana.evm.sendSponsored">
      <p>Journear pays the network fee, so this is free for you. You still approve it in the Journear window.</p>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={state.status === 'running'} onClick={onCheckIn}>
          <Signature size={18} aria-hidden />
          {state.status === 'running' ? 'Waiting for approval' : 'Check in'}
        </button>
      </div>
      {state.status === 'done' ? (
        <div className="result" data-tone="good">
          <div className="result-title">
            <CheckCircle size={18} weight="fill" aria-hidden /> Checked in.
          </div>
          <p style={{ margin: '6px 0 0' }}>
            <a href={`${BASE_SEPOLIA.explorer}/tx/${state.value.transactionHash}`} target="_blank" rel="noreferrer">
              See it on Basescan <ArrowSquareOut size={13} aria-hidden />
            </a>
          </p>
        </div>
      ) : null}
      {state.status === 'error' ? <ErrorNotice error={state.error} title="Not checked in." action="evm_sponsored" /> : null}
    </Panel>
  );
}
