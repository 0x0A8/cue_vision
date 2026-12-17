import { describe, expect, it } from 'vitest';
import { meanResult, proportionResult, trendOf, type StatEvent } from './result.ts';

const ev = (t: number, x: number, sessionId = 's1'): StatEvent => ({ t, sessionId, x });

describe('trendOf', () => {
  it('uses a trailing rolling mean within one session', () => {
    const events = [ev(3, 1), ev(1, 0), ev(2, 1), ev(4, 0)];
    expect(trendOf(events, 2)).toEqual([
      { t: 1, value: 0 },
      { t: 2, value: 0.5 },
      { t: 3, value: 1 },
      { t: 4, value: 0.5 },
    ]);
  });

  it('defaults to a 10-event window', () => {
    const events = Array.from({ length: 12 }, (_, i) => ev(i, i < 2 ? 1 : 0));
    const trend = trendOf(events);
    expect(trend[9]?.value).toBeCloseTo(0.2);
    expect(trend[11]?.value).toBe(0);
  });

  it('gives one point per session across sessions', () => {
    const events = [ev(10, 1, 'a'), ev(30, 0, 'b'), ev(20, 0, 'a'), ev(40, 1, 'b'), ev(41, 1, 'b')];
    expect(trendOf(events)).toEqual([
      { t: 10, value: 0.5 },
      { t: 30, value: 2 / 3 },
    ]);
  });

  it('is empty without events', () => {
    expect(trendOf([])).toEqual([]);
  });
});

describe('results', () => {
  it('proportion: value, n, threshold, Wilson interval, secondary, note', () => {
    const r = proportionResult([ev(1, 1), ev(2, 0)], 2, { secondary: { k: 3 }, note: 'x' });
    expect(r.value).toBe(0.5);
    expect(r.n).toBe(2);
    expect(r.qualified).toBe(true);
    expect(r.ci?.lo).toBeCloseTo(0.0945312, 6);
    expect(r.secondary).toEqual({ k: 3 });
    expect(r.note).toBe('x');
  });

  it('proportion without events has no value and no interval', () => {
    const r = proportionResult([], 1);
    expect(r).toEqual({ value: null, n: 0, qualified: false, secondary: {}, trend: [] });
  });

  it('mean', () => {
    const r = meanResult([ev(1, 2), ev(2, 4)], 3);
    expect(r.value).toBe(3);
    expect(r.qualified).toBe(false);
    expect(r.ci).toBeUndefined();
    expect(r.note).toBeUndefined();
  });
});
