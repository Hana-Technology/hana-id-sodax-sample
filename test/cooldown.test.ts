import { beforeEach, describe, expect, it } from 'vitest';
import { isSodaxTransportFailure, noteSodaxAnswered, noteSodaxFailure, resetSodaxCooldown, sodaxCooldownLeft, sodaxUnavailableMessage } from '../src/sodax/cooldown';

describe('the pause after Sodax fails', () => {
  beforeEach(resetSodaxCooldown);

  it('is off until a failure', () => {
    expect(sodaxCooldownLeft(1_000)).toBe(0);
  });

  it('starts at 30 s, doubles, and stops at 5 minutes', () => {
    const waits = Array.from({ length: 7 }, () => {
      noteSodaxFailure(0);
      return sodaxCooldownLeft(0);
    });
    expect(waits).toEqual([30_000, 60_000, 120_000, 240_000, 300_000, 300_000, 300_000]);
  });

  it('ends when the time is up', () => {
    noteSodaxFailure(0);
    expect(sodaxCooldownLeft(29_999)).toBe(1);
    expect(sodaxCooldownLeft(30_000)).toBe(0);
  });

  it('resets after one good answer', () => {
    noteSodaxFailure(0);
    noteSodaxFailure(0);
    noteSodaxAnswered();
    expect(sodaxCooldownLeft(0)).toBe(0);
    noteSodaxFailure(0);
    expect(sodaxCooldownLeft(0)).toBe(30_000);
  });

  it('says it may be a limit, and that it is paused', () => {
    noteSodaxFailure(0);
    expect(sodaxUnavailableMessage(0)).toMatch(/limiting requests.*Paused until/);
  });
});

describe('which failures pause the page', () => {
  it.each([
    ['UNKNOWN', 'Failed to fetch'],
    ['UNKNOWN', 'something else'],
    ['429', 'temporarily_blocked'],
    ['503', 'Service unavailable'],
    ['-1', 'request timed out'],
  ])('%s %s: yes', (code, message) => {
    expect(isSodaxTransportFailure(code, message)).toBe(true);
  });

  it("the solver's own refusal: no", () => {
    expect(isSodaxTransportFailure('-23', 'Input amount too low')).toBe(false);
  });
});
