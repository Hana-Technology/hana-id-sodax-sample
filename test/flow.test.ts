import { describe, expect, it } from 'vitest';
import { flowMode, keepChoice, pairKey, pickDestination, pickSource, resetsPair, type FlowChoice } from '../src/swap/flow';
import { DEMO_CHAINS, tokenById } from '../src/sodax/tokens';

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

describe('flowMode: the route table decides the bridge', () => {
  it('starts on Bridge for USDC to Solana or Sui, and from Sui', () => {
    expect(flowMode(baseUsdc, tokenById('solana:USDC'), null)).toBe('bridge');
    expect(flowMode(tokenById('sui:USDC'), stellarUsdc, null)).toBe('bridge');
  });

  it('starts on Bridge for Solana USDC → Sui USDC (hana-id M6h)', () => {
    expect(flowMode(tokenById('solana:USDC'), tokenById('sui:USDC'), null)).toBe('bridge');
  });

  it('forces Swap for a pair the bridge can’t carry, to or from Solana and Sui', () => {
    const pair = { from: tokenById('solana:SOL'), to: tokenById('sui:USDC') };
    expect(flowMode(pair.from, pair.to, { pair: pairKey(pair.from, pair.to), mode: 'bridge' })).toBe('swap');
    expect(flowMode(tokenById('base:EURC'), tokenById('solana:USDC'), null)).toBe('swap');
  });
});

describe('pickSource: the source picker', () => {
  const ids = (p: { from: { id: string }; to: { id: string } }) => [p.from.id, p.to.id];

  it('flips the direction on the page’s two networks, as the old switch did', () => {
    expect(ids(pickSource({ from: baseUsdc, to: stellarUsdc }, 'stellar'))).toEqual(['stellar:USDC', 'base:USDC']);
    // ETH → USDC becomes USDC → ETH.
    expect(ids(pickSource({ from: baseEth, to: stellarUsdc }, 'stellar'))).toEqual(['stellar:USDC', 'base:ETH']);
    // ETH → XLM: neither symbol is on the other side, so each side starts on its gas token.
    expect(ids(pickSource({ from: baseEth, to: tokenById('stellar:XLM') }, 'stellar'))).toEqual(['stellar:XLM', 'base:ETH']);
    expect(ids(pickSource({ from: stellarEurc, to: tokenById('base:EURC') }, 'base'))).toEqual(['base:EURC', 'stellar:EURC']);
  });

  it('throws for a source the page doesn’t offer', () => {
    expect(() => pickSource({ from: baseEth, to: stellarUsdc }, 'solana')).toThrow(/No offered route/);
  });

  it('with four networks: keeps a destination the new source reaches, else takes its first', () => {
    const all = DEMO_CHAINS;
    expect(ids(pickSource({ from: baseUsdc, to: tokenById('sui:USDC') }, 'stellar', all))).toEqual(['stellar:USDC', 'sui:USDC']);
    // Only Base and Stellar are live sources, so picking Sui is refused.
    expect(() => pickSource({ from: baseUsdc, to: tokenById('sui:USDC') }, 'sui', all)).toThrow(/No offered route/);
  });
});

describe('pickDestination: the destination picker', () => {
  const ids = (p: { from: { id: string }; to: { id: string } }) => [p.from.id, p.to.id];

  it('keeps the symbols where the new destination has them, else its gas token', () => {
    const all = DEMO_CHAINS;
    expect(ids(pickDestination({ from: baseUsdc, to: stellarUsdc }, 'solana', all))).toEqual(['base:USDC', 'solana:USDC']);
    expect(ids(pickDestination({ from: baseEth, to: stellarEurc }, 'sui', all))).toEqual(['base:ETH', 'sui:SUI']);
  });

  it('throws for a destination the page doesn’t offer (Solana and Sui, today)', () => {
    expect(() => pickDestination({ from: baseUsdc, to: stellarUsdc }, 'solana')).toThrow(/No offered route/);
    expect(ids(pickDestination({ from: baseUsdc, to: stellarEurc }, 'stellar'))).toEqual(['base:USDC', 'stellar:EURC']);
  });
});

describe('resetsPair: a pair whose route closed goes back to the default', () => {
  it('resets a pair no longer offered, but not while it is being tracked', () => {
    expect(resetsPair(false, null, false)).toBe(true);
    expect(resetsPair(false, { phase: 'watching' }, false)).toBe(false);
    expect(resetsPair(true, null, false)).toBe(false);
    expect(resetsPair(true, { phase: 'watching' }, false)).toBe(false);
  });

  it('nor while Journear’s window is open for it (approve or send in flight, not tracked yet)', () => {
    expect(resetsPair(false, null, true)).toBe(false);
    expect(resetsPair(true, null, true)).toBe(false);
  });
});
