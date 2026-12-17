import { describe, expect, it } from 'vitest';
import { ALL_BALL_IDS, ballColorGroup, ballKind, isBallId } from './types.ts';

describe('ball identity helpers', () => {
  it('classifies kinds', () => {
    expect(ballKind(0)).toBe('cue');
    expect(ballKind(8)).toBe('eight');
    expect(ballKind(3)).toBe('solid');
    expect(ballKind(11)).toBe('stripe');
  });

  it('maps n and n+8 to the same colour group', () => {
    for (let n = 1; n <= 7; n++) {
      expect(ballColorGroup(n as 1)).toBe(ballColorGroup((n + 8) as 9));
    }
    expect(ballColorGroup(0)).toBe('white');
    expect(ballColorGroup(8)).toBe('black');
    expect(ballColorGroup(7)).toBe('maroon');
    expect(ballColorGroup(15)).toBe('maroon');
  });

  it('lists 16 ids and validates', () => {
    expect(ALL_BALL_IDS).toHaveLength(16);
    expect(isBallId(15)).toBe(true);
    expect(isBallId(16)).toBe(false);
    expect(isBallId(-1)).toBe(false);
    expect(isBallId(2.5)).toBe(false);
  });
});
