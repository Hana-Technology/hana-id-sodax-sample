// The two plain sends the widget builds (TestSends.tsx), as any Solana or Sui app builds them: a SOL transfer from the
// user to another address, the user paying the fee; one split of the gas coin and one transfer of the new coin to
// another address, sent by the user. This is the shape Journear Passport signs on these chains (the partner guide,
// section 8, "Solana" and "Sui"); test/sends.test.ts checks Journear Passport's Solana wallet accepts it.
import { PublicKey, SystemProgram, Transaction as SolanaTransaction } from '@solana/web3.js';
import { Transaction as SuiTransaction } from '@mysten/sui/transactions';

/** 0.001 SOL in lamports. */
export const LAMPORTS = 1_000_000;
/** 0.001 SUI in MIST. */
export const MIST = 1_000_000n;

/** A legacy transaction with one System Program transfer, paid by `from`. */
export function solanaPlainSend({ from, to, lamports, blockhash }: { from: PublicKey; to: PublicKey; lamports: number; blockhash: string }): SolanaTransaction {
  return new SolanaTransaction({ feePayer: from, recentBlockhash: blockhash }).add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }));
}

/** `splitCoins(gas, [mist])`, then `transferObjects([coin], to)`, sent by `from` (gas and the rest are resolved by the wallet on its node). */
export function suiPlainSend({ from, to, mist }: { from: string; to: string; mist: bigint }): SuiTransaction {
  const tx = new SuiTransaction();
  tx.setSender(from);
  const [coin] = tx.splitCoins(tx.gas, [mist]);
  tx.transferObjects([coin], to);
  return tx;
}
