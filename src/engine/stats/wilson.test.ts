import { describe, expect, it } from 'vitest';
import { wilson } from './wilson.ts';

describe('wilson', () => {
  it.each([
    [8, 10, 0.4901625, 0.9433178],
    [0, 10, 0, 0.2775328],
    [10, 10, 0.7224672, 1],
    [50, 100, 0.4038315, 0.5961685],
    [7, 11, 0.3538012, 0.8483353],
  ])('%i/%i matches reference values', (s, n, lo, hi) => {
    const ci = wilson(s, n);
    expect(ci?.lo).toBeCloseTo(lo, 6);
    expect(ci?.hi).toBeCloseTo(hi, 6);
  });

  it('is null without trials and rejects impossible counts', () => {
    expect(wilson(0, 0)).toBeNull();
    expect(() => wilson(3, 2)).toThrow();
    expect(() => wilson(-1, 2)).toThrow();
  });

  it('narrows with a smaller z', () => {
    const wide = wilson(5, 10);
    const narrow = wilson(5, 10, 1);
    expect(narrow?.lo).toBeGreaterThan(wide?.lo ?? 1);
  });
});
