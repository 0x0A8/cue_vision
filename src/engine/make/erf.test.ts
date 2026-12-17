import { describe, expect, it } from 'vitest';
import { erf, erfc } from './erf.ts';

/** Reference values (high-precision tables). */
const REF: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.1, 0.1124629160182849],
  [0.5, 0.5204998778130465],
  [1, 0.8427007929497149],
  [1.5, 0.9661051464753108],
  [2, 0.9953222650189527],
  [2.5, 0.999593047982555],
  [3, 0.9999779095030014],
  [3.5, 0.9999992569016276],
  [4, 0.9999999845827421],
];

/** Abramowitz-Stegun 7.1.26 (|error| ≤ 1.5e-7), as an independent cross-check. */
function erfAS(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const poly =
    t *
    (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const v = 1 - poly * Math.exp(-x * x);
  return x < 0 ? -v : v;
}

describe('erf', () => {
  it('matches reference values to 1e-14', () => {
    for (const [x, v] of REF) {
      expect(Math.abs(erf(x) - v)).toBeLessThan(1e-14);
      expect(Math.abs(erf(-x) + v)).toBeLessThan(1e-14);
    }
  });

  it('agrees with Abramowitz-Stegun 7.1.26 within its bound', () => {
    for (let x = -5; x <= 5; x += 0.01) expect(Math.abs(erf(x) - erfAS(x))).toBeLessThan(1.6e-7);
  });

  it('is monotone and saturates', () => {
    let prev = -1;
    for (let x = -6; x <= 6; x += 0.001) {
      const v = erf(x);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(erf(Infinity)).toBe(1);
    expect(erf(-Infinity)).toBe(-1);
    expect(erf(Number.NaN)).toBeNaN();
  });
});

describe('erfc', () => {
  it('is accurate in the tail and consistent near the origin', () => {
    expect(erfc(3) / 2.209049699858544e-5).toBeCloseTo(1, 13);
    expect(erfc(5) / 1.5374597944280349e-12).toBeCloseTo(1, 13);
    expect(erfc(10) / 2.088487583762545e-45).toBeCloseTo(1, 12);
    expect(erfc(0.5)).toBeCloseTo(1 - 0.5204998778130465, 15);
    expect(erfc(-1)).toBeCloseTo(1.8427007929497148, 15);
    expect(erfc(Infinity)).toBe(0);
    expect(erfc(Number.NaN)).toBeNaN();
  });
});
