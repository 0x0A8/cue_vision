import { describe, expect, it } from 'vitest';
import { firstDownCrossing } from './roots.ts';

describe('firstDownCrossing', () => {
  it('fires immediately when on or past the boundary heading out', () => {
    expect(firstDownCrossing(0, -1, 0, 10)).toBe(0);
    expect(firstDownCrossing(-1, -1, 0, 10)).toBe(0);
    expect(firstDownCrossing(0, 0, -1, 10)).toBe(0);
  });

  it('solves linear and quadratic crossings inside the window only', () => {
    expect(firstDownCrossing(10, -2, 0, 10)).toBeCloseTo(5);
    expect(firstDownCrossing(10, -2, 0, 4)).toBeNull();
    // Heading in, then curving back out: f = 1 + 2t − t², down-crossing at 1 + √2.
    expect(firstDownCrossing(1, 2, -1, 10)).toBeCloseTo(1 + Math.SQRT2);
    // Heading out but decelerating away before reaching it.
    expect(firstDownCrossing(10, -2, 1, 10)).toBeNull();
    // f = 4 − 5t + t²: crosses down at t = 1.
    expect(firstDownCrossing(4, -5, 1, 10)).toBeCloseTo(1);
  });

  it('ignores up-crossings and degenerate input', () => {
    expect(firstDownCrossing(-1, 1, 0, 10)).toBeNull();
    expect(firstDownCrossing(0, 0, 0, 10)).toBeNull();
    expect(firstDownCrossing(5, 1, 0, 10)).toBeNull();
  });
});
