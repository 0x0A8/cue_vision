import { describe, expect, it } from 'vitest';
import type { BallId } from '../../engine/types.ts';
import { assignIds, isRerack, marginConfidence } from './assign.ts';

const P = { unknownCost: 12, confidenceKappa: 2, lambdaDistance: 0.02 };

/** Log-likelihoods favouring `id` by `gap` nats over every other id. */
function ll(id: number, gap: number, second?: { id: number; gap: number }): Float64Array {
  const a = new Float64Array(16).fill(-gap);
  a[id] = 0;
  if (second) a[second.id] = -second.gap;
  return a;
}

describe('assignIds', () => {
  it('assigns the most likely distinct IDs with margin confidences', () => {
    const r = assignIds(
      {
        logLik: [ll(1, 10), ll(9, 10)],
        positions: [{ x: 0, y: 0 }, { x: 500, y: 0 }],
        available: [0, 1, 9],
        prior: null,
      },
      P,
    );
    expect(r.ids).toEqual([1, 9]);
    expect(r.confidence[0]).toBeCloseTo(marginConfidence(10, 2), 6);
  });

  it('breaks a pair ambiguity jointly (each ID used once)', () => {
    // Both look most like the 1; the second is only slightly less like the 9.
    const r = assignIds(
      {
        logLik: [ll(1, 10, { id: 9, gap: 6 }), ll(1, 10, { id: 9, gap: 1 })],
        positions: [{ x: 0, y: 0 }, { x: 300, y: 0 }],
        available: [1, 9],
        prior: null,
      },
      P,
    );
    expect(r.ids).toEqual([1, 9]);
    expect(r.confidence[1]).toBeGreaterThan(0.9);
  });

  it('keeps a prior ID within 8 mm even against the appearance', () => {
    const r = assignIds(
      {
        logLik: [ll(3, 4, { id: 7, gap: 2 })],
        positions: [{ x: 100, y: 100 }],
        available: [3, 7],
        prior: { balls: [{ id: 7, x: 104, y: 103, confidence: 1 }] },
      },
      P,
    );
    expect(r.ids).toEqual([7]);
  });

  it('leaves a detection unknown when no available ID fits, and excludes unavailable IDs', () => {
    const avail: BallId[] = [2, 3];
    const r = assignIds(
      { logLik: [ll(5, 30)], positions: [{ x: 0, y: 0 }], available: avail, prior: null },
      P,
    );
    expect(r.ids).toEqual([null]);
    expect(r.confidence).toEqual([0]);
    expect(assignIds({ logLik: [], positions: [], available: avail, prior: null }, P).ids).toEqual([]);
  });

  it('maps margins to confidence and flags re-racks', () => {
    expect(marginConfidence(0, 2)).toBe(0);
    expect(marginConfidence(-1, 2)).toBe(0);
    expect(marginConfidence(2, 2)).toBeCloseTo(1 - Math.exp(-1), 9);
    expect(isRerack(null, 15)).toBe(false);
    expect(isRerack({ balls: [] }, 2)).toBe(false);
    expect(isRerack({ balls: [] }, 3)).toBe(true);
  });
});
