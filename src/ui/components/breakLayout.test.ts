import { describe, expect, it } from 'vitest';
import { createTableSpec, mulberry32, rackedState, spreadState } from '../../engine/index.ts';
import { looksRacked, randomBreakSpread } from './breakLayout.ts';

const table = createTableSpec('9ft');

describe('break layout', () => {
  it('recognises a rack', () => {
    expect(looksRacked(table, rackedState(table))).toBe(true);
    expect(looksRacked(table, spreadState(table, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3))).toBe(false);
    expect(looksRacked(table, { balls: [] })).toBe(false);
  });
  it('spreads every ball without overlaps, deterministically', () => {
    const a = randomBreakSpread(table, rackedState(table), mulberry32(7));
    const b = randomBreakSpread(table, rackedState(table), mulberry32(7));
    expect(a).toEqual(b);
    expect(a.balls).toHaveLength(16);
    for (const x of a.balls)
      for (const y of a.balls)
        if (x.id < y.id)
          expect(Math.hypot(x.x - y.x, x.y - y.y)).toBeGreaterThan(table.ballRadius * 2);
    const cue = a.balls.find((x) => x.id === 0);
    expect(cue?.x).toBeLessThan(0);
    expect(looksRacked(table, a)).toBe(false);
  });
});
