// Stellar trustlines through Sodax's Stellar spoke service. Holding (or receiving) USDC or EURC on Stellar needs a
// trustline to Circle's issuer first: a classic change_trust operation, signed by the account itself. Sodax builds
// it (`requestTrustline({ raw: true })`, no limit, so "unlimited"); Hana's Stellar provider signs and sends it.
import './polyfills';
import { ChainKeys, type StellarRawTransaction } from '@sodax/sdk';
import type { DemoToken } from '../tokens';
import { getSodax } from './sodax';

/**
 * The unsigned change_trust transaction for `token` on `address`'s account. Build it before the click (it reads the
 * account's sequence number); the account must exist and keep 0.5 XLM spendable for the trustline's reserve.
 */
export async function buildTrustline(address: string, token: DemoToken): Promise<StellarRawTransaction> {
  if (token.kind !== 'stellar-asset') throw new Error(`${token.symbol} doesn’t need a trustline`);
  const sodax = await getSodax();
  const tx = await sodax.spoke.stellar.requestTrustline({
    srcAddress: address,
    srcChainKey: ChainKeys.STELLAR_MAINNET,
    token: token.sodaxAddress,
    amount: 0n,
    raw: true,
  });
  if (typeof tx === 'string') throw new Error('Sodax returned a hash instead of the unsigned trustline transaction');
  return tx;
}
