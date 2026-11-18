// Gas-free EVM actions (`hana.evm`, SDK 0.5.0; docs/integration.md section 8, "Gas-free actions"): Journear's relayer
// sends a batch of contract calls for the user and Journear pays the network fee, after the user approves it in
// Journear's window (never automatically). Off unless Journear has turned it on for the app on that chain, and only for
// the contracts and functions Journear has allowed for the app (ask Journear to add yours). No Journear environment
// offers it yet, so on sandbox-dev today `hana.evm.sponsoredChains` is empty and the Sign page's check-in never shows.
//
// The sample's action is Journear's demo check-in, `checkIn()` on its CheckIn contract (`DEMO_CHECK_IN`, pinned per
// chain in @hana-id/core; today only the local test chain 31337 has one, so on Base Sepolia there is no target yet).
// In your app, `checkInTarget` is where your own allowed contract and calldata go.
import { DEMO_CHECK_IN, DEMO_CHECK_IN_CALLDATA } from '@hana-id/core';
import type { HanaEvm, SendSponsoredResult } from '@hana-id/web';
import { BASE_SEPOLIA } from './config';

/** The chain the check-in runs on: Base Sepolia, the first chain Journear plans to pay network fees on. */
export const CHECK_IN_CHAIN_ID = BASE_SEPOLIA.id;

/** One gas-free call: the contract, its calldata (value is always 0) and the chain. */
export interface CheckInTarget {
  chainId: number;
  to: `0x${string}`;
  data: `0x${string}`;
}

/** The call to make on `chainId`, or null when there is none there. Put your own allowed contract here. */
export function checkInTarget(chainId: number): CheckInTarget | null {
  const pinned = Object.hasOwn(DEMO_CHECK_IN, chainId) ? DEMO_CHECK_IN[chainId] : undefined;
  return pinned ? { chainId, to: pinned.address, data: DEMO_CHECK_IN_CALLDATA } : null;
}

/** What the gate needs from the client (a HanaClient has all of it). */
export interface SponsorClient {
  ready: Promise<unknown>;
  evm: Pick<HanaEvm, 'sponsoredChains' | 'sponsorship' | 'sendSponsored'>;
}

/**
 * The check-in to offer, or null to show nothing. Only when all hold: the user is signed in; the client is ready (the
 * vault reports `sponsoredChains` in `ready`: before it, `sponsorship()` answers `chain_not_enabled`); Journear pays fees
 * on the chain for this environment; there is a call to make there; and `sponsorship(chainId)` says `available` for
 * this app now. A failed check hides it too.
 */
export async function checkInOffer(client: SponsorClient, signedIn: boolean, chainId = CHECK_IN_CHAIN_ID, target = checkInTarget(chainId)): Promise<CheckInTarget | null> {
  if (!signedIn) return null;
  try {
    await client.ready;
  } catch {
    return null;
  }
  if (!client.evm.sponsoredChains.includes(chainId) || target === null) return null;
  try {
    const status = await client.evm.sponsorship(chainId);
    return status.available ? target : null;
  } catch (e) {
    console.warn('Journear sponsorship check failed; the check-in stays hidden', e);
    return null;
  }
}

/** Sends the check-in: call it synchronously in the click, so Journear's approval window opens in it. */
export function sendCheckIn(client: SponsorClient, target: CheckInTarget): Promise<SendSponsoredResult> {
  return client.evm.sendSponsored({ chainId: target.chainId, calls: [{ to: target.to, data: target.data }] });
}
