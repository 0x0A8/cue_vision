import { describe, expect, it } from 'vitest';
import { gaussian, mulberry32 } from './random.ts';

describe('mulberry32', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = mulberry32(123);
    const b = mulberry32(123);
    const c = mulberry32(124);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });
});

describe('gaussian', () => {
  it('has the requested mean and standard deviation', () => {
    const rng = mulberry32(7);
    const n = 20000;
    const xs = Array.from({ length: n }, () => gaussian(rng, 3, 2));
    const mean = xs.reduce((s, x) => s + x, 0) / n;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
    expect(mean).toBeCloseTo(3, 1);
    expect(sd).toBeCloseTo(2, 1);
  });

  it('defaults to the standard normal and stays finite when the generator returns 0', () => {
    expect(Number.isFinite(gaussian(() => 0))).toBe(true);
    const rng = mulberry32(1);
    const xs = Array.from({ length: 5000 }, () => gaussian(rng));
    expect(Math.abs(xs.reduce((s, x) => s + x, 0) / 5000)).toBeLessThan(0.05);
  });
});
