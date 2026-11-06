// EVM signing through Hana's EIP-1193 provider (`hana.ethereum`, or `useWallet('evm').provider`).
// docs/integration.md section 8, "EVM (EIP-1193)". Every signing call opens Hana's approval popup, so call these
// directly in a click handler, before any `await`.
import type { HanaEthereumProvider } from '@hana-id/web';
import { keccak256, numberToHex, stringToHex, verifyMessage, type Hex } from 'viem';
import { BASE_SEPOLIA } from './config';

/** personal_sign: Hana shows the message and the user approves. Resolves with the 65-byte signature. */
export function personalSign(provider: HanaEthereumProvider, address: string, message: string): Promise<Hex> {
  return provider.request({ method: 'personal_sign', params: [stringToHex(message), address] }) as Promise<Hex>;
}

/** Checks a personal_sign signature locally (no Hana call): did this address sign this message? */
export function checkPersonalSign(address: string, message: string, signature: Hex): Promise<boolean> {
  return verifyMessage({ address: address as Hex, message, signature });
}

export interface PreparedTx {
  from: Hex;
  to: Hex;
  value: Hex;
  gas: Hex;
  nonce: Hex;
  maxFeePerGas: Hex;
  maxPriorityFeePerGas: Hex;
  chainId: Hex;
  type: '0x2';
}

/**
 * Builds a 0 ETH transfer to the user's own address on Base Sepolia, with nonce and fees read from the RPC through
 * `hana.ethereum` (read-only methods are forwarded to the chain's rpcUrl). Do this BEFORE the click: the click handler
 * must call the signing method synchronously so Hana's popup can open.
 */
export async function prepareSelfTransfer(provider: HanaEthereumProvider, address: string): Promise<PreparedTx> {
  const [nonce, gasPrice, tip] = await Promise.all([
    provider.request({ method: 'eth_getTransactionCount', params: [address, 'pending'] }) as Promise<Hex>,
    provider.request({ method: 'eth_gasPrice' }) as Promise<Hex>,
    provider.request({ method: 'eth_maxPriorityFeePerGas' }).catch(() => '0x0') as Promise<Hex>,
  ]);
  const maxPriorityFeePerGas = BigInt(tip);
  const maxFeePerGas = BigInt(gasPrice) * 2n + maxPriorityFeePerGas;
  return {
    from: address as Hex,
    to: address as Hex,
    value: '0x0',
    gas: numberToHex(21_000),
    nonce,
    maxFeePerGas: numberToHex(maxFeePerGas),
    maxPriorityFeePerGas: numberToHex(maxPriorityFeePerGas),
    chainId: numberToHex(BASE_SEPOLIA.id),
    type: '0x2',
  };
}

/** eth_signTransaction: the user approves in Hana's popup; resolves with the signed raw transaction (not broadcast). */
export function signTransaction(provider: HanaEthereumProvider, tx: PreparedTx): Promise<Hex> {
  return provider.request({ method: 'eth_signTransaction', params: [tx] }) as Promise<Hex>;
}

/** The hash the signed transaction will have once broadcast. */
export function txHash(signedTx: Hex): Hex {
  return keccak256(signedTx);
}

/** eth_sendRawTransaction: forwarded to the chain's RPC. Hana signs nothing here. Needs Base Sepolia ETH for gas. */
export function broadcast(provider: HanaEthereumProvider, signedTx: Hex): Promise<Hex> {
  return provider.request({ method: 'eth_sendRawTransaction', params: [signedTx] }) as Promise<Hex>;
}

/** The balance on the provider's current chain (Base Sepolia by default), in wei. */
export async function balanceWei(provider: HanaEthereumProvider, address: string): Promise<bigint> {
  return BigInt((await provider.request({ method: 'eth_getBalance', params: [address, 'latest'] })) as Hex);
}
