// Balances on Base mainnet, read straight from a public RPC with viem. Read-only, no wallet involved: it works for
// any address, signed in or not. (Hana's `hana.ethereum` forwards reads too, but only to its current chain, and a
// test app can't switch it to a mainnet chain.)
import { createPublicClient, erc20Abi, http, type Address } from 'viem';
import { base } from 'viem/chains';
import { BASE_MAINNET } from '../hana/config';
import { tokensOn, type DemoToken } from '../tokens';

const client = createPublicClient({ chain: base, transport: http(BASE_MAINNET.rpcUrl, { timeout: 15_000, retryCount: 1 }) });

export interface BaseBalances {
  /** Token id → amount in smallest units. */
  amounts: Map<string, bigint>;
}

export async function readBaseBalances(address: string, tokens: DemoToken[] = tokensOn('base')): Promise<BaseBalances> {
  const owner = address as Address;
  const entries = await Promise.all(
    tokens.map(async (t): Promise<[string, bigint]> => {
      if (t.kind === 'evm-native') return [t.id, await client.getBalance({ address: owner })];
      if (!t.contract) throw new Error(`${t.id} has no contract`);
      return [t.id, await client.readContract({ address: t.contract, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })];
    }),
  );
  return { amounts: new Map(entries) };
}
