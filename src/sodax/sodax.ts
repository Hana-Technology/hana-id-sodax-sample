// One Sodax instance for the page. In @sodax/sdk 2.2.0 to 2.4.0 `initialize()` does nothing (Sodax turned dynamic fetching off),
// so the chain and token config is the one packaged with the SDK; it stays called because it is the SDK's documented
// start-up step. Sodax is mainnet-only: everything here reads mainnet data; nothing in this file signs.
//
// The RPCs Sodax uses for Base, Arbitrum, Stellar and Sonic are the page's own (src/hana/config.ts, overridable in .env.local), so the
// balances, the swap building and Hana's providers all read the same nodes. Read the effective values from
// `sodax.config.spokeChainConfig`.
import './polyfills';
import { ChainKeys, Sodax } from '@sodax/sdk';
import { ARBITRUM_MAINNET, BASE_MAINNET, SONIC_MAINNET, STELLAR_PUBNET } from '../hana/config';

let instance: Promise<Sodax> | null = null;

export function getSodax(): Promise<Sodax> {
  instance ??= (async () => {
    const sodax = new Sodax({
      chains: {
        [ChainKeys.BASE_MAINNET]: { rpcUrl: BASE_MAINNET.rpcUrl },
        [ChainKeys.ARBITRUM_MAINNET]: { rpcUrl: ARBITRUM_MAINNET.rpcUrl },
        [ChainKeys.STELLAR_MAINNET]: { horizonRpcUrl: STELLAR_PUBNET.horizonUrl, sorobanRpcUrl: STELLAR_PUBNET.sorobanRpcUrl },
        [ChainKeys.SONIC_MAINNET]: { rpcUrl: SONIC_MAINNET.rpcUrl },
      },
      // No partner fee on swaps or bridges: `swaps.partnerFee` and `bridge.partnerFee` (each a `fee`) are left out
      // (test/sonic-sodax-config.test.ts).
    });
    const init = await sodax.config.initialize();
    if (!init.ok) console.warn('Sodax config: using packaged defaults', init.error);
    return sodax;
  })();
  // A failed start (offline) isn't cached: the next call tries again.
  instance.catch(() => {
    instance = null;
  });
  return instance;
}
