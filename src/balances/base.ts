// Balances on Base, Arbitrum and Sonic mainnet, read straight from a public RPC with viem. Read-only, no wallet involved: it works
// for any address, signed in or not. (Hana's `hana.ethereum` forwards reads too, but only to its current chain, and a
// test app can't switch it to a mainnet chain.)
import { createPublicClient, erc20Abi, http, type Address, type PublicClient } from 'viem';
import { arbitrum, base, sonic } from 'viem/chains';
import { ARBITRUM_MAINNET, BASE_MAINNET, SONIC_MAINNET } from '../hana/config';
import { tokensOn, type DemoToken } from '../sodax/tokens';

/** The EVM networks the page reads. */
export type EvmBalanceChain = 'base' | 'arbitrum' | 'sonic';

const clients: Record<EvmBalanceChain, PublicClient> = {
  base: createPublicClient({ chain: base, transport: http(BASE_MAINNET.rpcUrl, { timeout: 15_000, retryCount: 1 }) }) as PublicClient,
  arbitrum: createPublicClient({ chain: arbitrum, transport: http(ARBITRUM_MAINNET.rpcUrl, { timeout: 15_000, retryCount: 1 }) }) as PublicClient,
  sonic: createPublicClient({ chain: sonic, transport: http(SONIC_MAINNET.rpcUrl, { timeout: 15_000, retryCount: 1 }) }) as PublicClient,
};

export interface BaseBalances {
  /** Token id → amount in smallest units. */
  amounts: Map<string, bigint>;
}

/** The reads one balance needs: the coin, or an ERC-20's `balanceOf`. A fake stands in for it in tests. */
export type EvmReader = Pick<PublicClient, 'getBalance' | 'readContract'>;

/** Every token of `chain` held by `address`: the gas token (ETH, S) and each ERC-20 by `balanceOf`. */
export async function readEvmBalances(chain: EvmBalanceChain, address: string, tokens: DemoToken[] = tokensOn(chain), client: EvmReader = clients[chain]): Promise<BaseBalances> {
  const owner = address as Address;
  const entries = await Promise.all(
    tokens.map(async (t): Promise<[string, bigint]> => {
      if (t.kind === 'evm-native') return [t.id, await client.getBalance({ address: owner })];
      if (!t.contract) throw new Error(`${t.id} has no contract`);
      return [t.id, (await client.readContract({ address: t.contract, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })) as bigint];
    }),
  );
  return { amounts: new Map(entries) };
}

export const readBaseBalances = (address: string, tokens: DemoToken[] = tokensOn('base')): Promise<BaseBalances> => readEvmBalances('base', address, tokens);
export const readArbitrumBalances = (address: string, tokens: DemoToken[] = tokensOn('arbitrum')): Promise<BaseBalances> => readEvmBalances('arbitrum', address, tokens);
export const readSonicBalances = (address: string, tokens: DemoToken[] = tokensOn('sonic')): Promise<BaseBalances> => readEvmBalances('sonic', address, tokens);
