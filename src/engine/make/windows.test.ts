import { describe, expect, it } from 'vitest';
import { computePockets } from '../table/pockets.ts';
import { createTableSpec } from '../table/spec.ts';
import { DEFAULT_POCKET_WINDOWS, effectiveHalfWindow, interpolateWindow } from './windows.ts';

const deg = (d: number): number => (d * Math.PI) / 180;
const R = 28.575;

describe('window tables', () => {
  it('interpolates linearly and rejects beyond the last knot', () => {
    const c = DEFAULT_POCKET_WINDOWS.corner;
    expect(interpolateWindow(c, -0.1)).toBe(28);
    expect(interpolateWindow(c, 0)).toBe(28);
    expect(interpolateWindow(c, deg(10))).toBeCloseTo(26.5);
    expect(interpolateWindow(c, deg(45))).toBeCloseTo(15);
    expect(interpolateWindow(c, deg(50))).toBeCloseTo(7.5);
    expect(interpolateWindow(c, deg(55))).toBeCloseTo(0);
    expect(interpolateWindow(c, deg(60))).toBe(0);
    expect(interpolateWindow(DEFAULT_POCKET_WINDOWS.side, deg(35))).toBeCloseTo(14);
  });

  it('uses the default tables for default mouths and scales with the mouth width', () => {
    const pockets = computePockets(createTableSpec('9ft'));
    const corner = pockets[0];
    const side = pockets[1];
    if (corner === undefined || side === undefined) throw new Error('pockets');
    expect(effectiveHalfWindow(corner, 0, R)).toBeCloseTo(28);
    expect(effectiveHalfWindow(side, deg(20), R)).toBeCloseTo(26);
    const wide = computePockets(createTableSpec('9ft', { cornerMouth: 124 }))[0];
    if (wide === undefined) throw new Error('pockets');
    expect(effectiveHalfWindow(wide, 0, R)).toBeCloseTo((28 * (124 - 2 * R)) / (114 - 2 * R));
    const custom = {
      corner: {
        knots: [
          [0, 10],
          [deg(30), 0],
        ] as const,
        referenceMouth: 114,
      },
      side: DEFAULT_POCKET_WINDOWS.side,
    };
    expect(effectiveHalfWindow(corner, deg(15), R, custom)).toBeCloseTo(5);
  });
});
