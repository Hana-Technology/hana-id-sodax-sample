import { describe, expect, it } from 'vitest';
import { BRIDGE_TTL_MS, isBridgeStale } from '../src/sodax/bridge';

describe('a built bridge goes stale', () => {
  it('is fresh just before the limit and stale at it', () => {
    expect(isBridgeStale({ builtAt: 1_000 }, 1_000 + BRIDGE_TTL_MS - 1)).toBe(false);
    expect(isBridgeStale({ builtAt: 1_000 }, 1_000 + BRIDGE_TTL_MS)).toBe(true);
  });
});
