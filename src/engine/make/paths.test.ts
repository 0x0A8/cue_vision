import { describe, expect, it } from 'vitest';
import type { BallPos } from '../types.ts';
import { firstBlocker } from './paths.ts';

const R = 28.575;

describe('firstBlocker', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 1000, y: 0 };
  it('returns null on a clear path and ignores excluded balls', () => {
    const balls: BallPos[] = [
      { id: 0, x: 500, y: 0 },
      { id: 3, x: 500, y: 0 },
      { id: 4, x: 500, y: 2 * R },
    ];
    expect(firstBlocker(from, to, balls, 2 * R, 0, 3)).toBeNull();
  });

  it('returns the blocker met first along the path', () => {
    const balls: BallPos[] = [
      { id: 5, x: 700, y: 10 },
      { id: 6, x: 300, y: -40 },
      { id: 7, x: 100, y: 200 },
    ];
    expect(firstBlocker(from, to, balls, 2 * R, 0, 1)).toBe(6);
  });
});
