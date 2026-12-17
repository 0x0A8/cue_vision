import { describe, expect, it } from 'vitest';
import { hexAt, hexBin, hexCentre } from './heatmap.ts';

describe('hex bins', () => {
  it('locates points, including both cube-rounding corrections', () => {
    expect(hexAt(0, 0)).toEqual({ q: 0, r: 0 });
    expect(hexAt(49, 0)).toEqual({ q: 0, r: 0 });
    expect(hexAt(100, 0)).toEqual({ q: 1, r: 0 });
    expect(hexAt(50, 86.6)).toEqual({ q: 0, r: 1 });
    // q is the worst-rounded coordinate
    expect(hexAt(35, -34.64)).toEqual({ q: 0, r: 0 });
    // r is the worst-rounded coordinate
    expect(hexAt(-12.5, 47.63)).toEqual({ q: 0, r: 0 });
    expect(hexAt(-50, -86.6)).toEqual({ q: 0, r: -1 });
  });

  it('neighbouring centres are 100 mm apart', () => {
    const c = hexCentre(0, 1);
    expect(c.x).toBeCloseTo(50);
    expect(c.y).toBeCloseTo(86.6025);
    expect(Math.hypot(c.x, c.y)).toBeCloseTo(100);
    expect(hexCentre(2, 0, 50).x).toBeCloseTo(100);
  });

  it('bins points with count and mean, ordered by r then q', () => {
    const bins = hexBin([
      { x: 0, y: 0, value: 1 },
      { x: 50, y: 86.6, value: 0.8 },
      { x: 35, y: -34.64, value: 0.5 },
      { x: 100, y: 0, value: 0.2 },
      { x: -12.5, y: 47.63, value: 0.3 },
    ]);
    expect(bins.map((b) => [b.q, b.r, b.count])).toEqual([
      [0, 0, 3],
      [1, 0, 1],
      [0, 1, 1],
    ]);
    expect(bins[0]?.mean).toBeCloseTo(0.6);
    expect(bins[1]?.x).toBeCloseTo(100);
    expect(bins[2]?.mean).toBe(0.8);
  });
});
