import { describe, expect, it } from 'vitest';
import { buildConfig } from '../src/hana/config';

describe('buildConfig', () => {
  it('builds a sandbox-dev config with Base Sepolia as the default chain', () => {
    const { hana, problem } = buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_9fJk2mNpQrStUvWxYz', VITE_HANA_ENVIRONMENT: '' });
    expect(problem).toBeNull();
    expect(hana.environment).toBe('sandbox-dev');
    expect(hana.evm?.defaultChainId).toBe(84532);
    expect(hana.evm?.chains.map((c) => c.id)).toEqual([84532, 8453, 42161, 146]);
    expect(hana.stellar?.networkPassphrase).toBe('Test SDF Network ; September 2015');
    expect(hana.announce, 'the session chip speaks for sign-in, not the SDK as well').toBe(false);
    expect(hana.unconfirmedAddresses, 'a returning user sees their wallet early').toBe('read-only');
  });

  it('reports a missing or placeholder key instead of starting Journear', () => {
    expect(buildConfig({}).problem).toEqual({ kind: 'missing_key' });
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_replace_me' }).problem).toEqual({ kind: 'missing_key' });
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'sk_live_nope' }).problem).toEqual({ kind: 'bad_key' });
  });

  it("uses the SDK's key rule, so a short or mistyped key gets the setup screen, not the SDK's start-up error", () => {
    // Too short, and a character base58 leaves out (0, O, I, l): both pass a looser pk_test_[A-Za-z0-9]+ check.
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_abc' }).problem).toEqual({ kind: 'bad_key' });
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_9fJk2mNpQrStUvWxY0' }).problem).toEqual({ kind: 'bad_key' });
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_live_9fJk2mNpQrStUvWxYz' }).problem).toBeNull();
  });

  it('reports an environment this SDK build does not ship', () => {
    expect(buildConfig({ VITE_HANA_PUBLISHABLE_KEY: 'pk_test_9fJk2mNpQrStUvWxYz', VITE_HANA_ENVIRONMENT: 'mainnet' }).problem).toEqual({
      kind: 'unknown_env',
      env: 'mainnet',
    });
  });
});
