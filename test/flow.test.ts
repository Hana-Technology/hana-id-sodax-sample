import { describe, expect, it } from 'vitest';
import { flowMode, keepChoice, pairKey, type FlowChoice } from '../src/swap/flow';
import { tokenById } from '../src/tokens';

const baseUsdc = tokenById('base:USDC');
const stellarUsdc = tokenById('stellar:USDC');
const baseEth = tokenById('base:ETH');
const stellarEurc = tokenById('stellar:EURC');

describe('flowMode: the default and the switch', () => {
  it('starts on Bridge for USDC ⇄ USDC, both ways', () => {
    expect(flowMode(baseUsdc, stellarUsdc, null)).toBe('bridge');
    expect(flowMode(stellarUsdc, baseUsdc, null)).toBe('bridge');
  });

  it('forces Swap on every other pair, whatever was chosen', () => {
    const choice: FlowChoice = { pair: pairKey(baseEth, stellarUsdc), mode: 'bridge' };
    expect(flowMode(baseEth, stellarUsdc, choice)).toBe('swap');
    expect(flowMode(baseUsdc, stellarEurc, null)).toBe('swap');
    expect(flowMode(tokenById('base:EURC'), stellarEurc, null)).toBe('swap');
  });

  it('respects the user’s choice while the pair stays', () => {
    const swap: FlowChoice = { pair: pairKey(baseUsdc, stellarUsdc), mode: 'swap' };
    const bridge: FlowChoice = { ...swap, mode: 'bridge' };
    expect(flowMode(baseUsdc, stellarUsdc, swap)).toBe('swap');
    expect(flowMode(baseUsdc, stellarUsdc, bridge)).toBe('bridge');
  });

  it('ignores a choice made for another pair (flipping the direction is another pair)', () => {
    const swap: FlowChoice = { pair: pairKey(baseUsdc, stellarUsdc), mode: 'swap' };
    expect(flowMode(stellarUsdc, baseUsdc, swap)).toBe('bridge');
  });
});

describe('keepChoice: a choice lasts as long as the pair', () => {
  const key = pairKey(baseUsdc, stellarUsdc);
  const swap: FlowChoice = { pair: key, mode: 'swap' };

  it('keeps the choice for the same pair', () => {
    expect(keepChoice(swap, key)).toBe(swap);
  });

  it('forgets it when the pair changes, so coming back starts on Bridge', () => {
    const other = pairKey(baseEth, stellarUsdc);
    expect(keepChoice(swap, other)).toBeNull();
    // Away and back: the page has already dropped the choice, so the default applies again.
    expect(flowMode(baseUsdc, stellarUsdc, keepChoice(keepChoice(swap, other), key))).toBe('bridge');
  });

  it('has nothing to keep without a choice', () => {
    expect(keepChoice(null, key)).toBeNull();
  });
});
