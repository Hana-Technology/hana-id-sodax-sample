// One Sodax instance for the page. `initialize()` loads Sodax's live chain and token config (with packaged defaults as
// the fallback). Sodax is mainnet-only: everything here reads mainnet data; nothing in this file signs.
import './polyfills';
import { Sodax } from '@sodax/sdk';

let instance: Promise<Sodax> | null = null;

export function getSodax(): Promise<Sodax> {
  instance ??= (async () => {
    const sodax = new Sodax();
    const init = await sodax.config.initialize();
    if (!init.ok) console.warn('Sodax config: using packaged defaults', init.error);
    return sodax;
  })();
  return instance;
}
