// Stellar through Hana's signer (`hana.stellar`, or `useWallet('stellar').signer`). docs/integration.md section 8,
// "Stellar". Hana only signs: building, simulating and submitting transactions is up to you.
import type { HanaStellarSigner } from '@hana-id/web';
import { STELLAR_TESTNET } from './config';

/** SEP-53 message signing. Opens Hana's approval popup every time, so call it in a click handler. */
export function signStellarMessage(signer: HanaStellarSigner, message: string) {
  return signer.signMessage(message); // → { signedMessage (base64), signerAddress }
}

/** The native XLM balance on the Stellar testnet, or null when the account isn't funded (created) yet. */
export async function stellarTestnetBalance(address: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchImpl(`${STELLAR_TESTNET.horizonUrl}/accounts/${encodeURIComponent(address)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { balances?: { asset_type: string; balance: string }[] };
  return body.balances?.find((b) => b.asset_type === 'native')?.balance ?? '0';
}
