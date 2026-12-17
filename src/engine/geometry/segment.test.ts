import { describe, expect, it } from 'vitest';
import {
  closestParamOnSegment,
  closestPointOnSegment,
  pointSegmentDistance,
  rayCircleIntersection,
  raySegmentIntersection,
  sweptCircleBlocked,
} from './segment.ts';

const a = { x: 0, y: 0 };
const b = { x: 10, y: 0 };

describe('point / segment', () => {
  it('clamps the closest parameter to the segment', () => {
    expect(closestParamOnSegment({ x: 5, y: 3 }, a, b)).toBeCloseTo(0.5);
    expect(closestParamOnSegment({ x: -5, y: 3 }, a, b)).toBe(0);
    expect(closestParamOnSegment({ x: 15, y: 3 }, a, b)).toBe(1);
    expect(closestParamOnSegment({ x: 4, y: 4 }, a, a)).toBe(0);
  });

  it('computes closest points and distances', () => {
    expect(closestPointOnSegment({ x: 5, y: 3 }, a, b)).toEqual({ x: 5, y: 0 });
    expect(pointSegmentDistance({ x: 5, y: 3 }, a, b)).toBeCloseTo(3);
    expect(pointSegmentDistance({ x: 13, y: 4 }, a, b)).toBeCloseTo(5);
  });

  it('blocks a swept circle only when strictly closer than the clearance', () => {
    expect(sweptCircleBlocked(a, b, { x: 5, y: 1.9 }, 2)).toBe(true);
    expect(sweptCircleBlocked(a, b, { x: 5, y: 2 }, 2)).toBe(false);
    expect(sweptCircleBlocked(a, b, { x: 11.5, y: 0 }, 2)).toBe(true);
  });
});

describe('ray intersections', () => {
  it('intersects a ray with a segment', () => {
    const hit = raySegmentIntersection(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 5, y: -1 },
      { x: 5, y: 3 },
    );
    expect(hit?.t).toBeCloseTo(5);
    expect(hit?.u).toBeCloseTo(0.25);
    expect(hit?.point).toEqual({ x: 5, y: 0 });
  });

  it('rejects parallel, behind and off-segment configurations', () => {
    const o = { x: 0, y: 0 };
    const d = { x: 1, y: 0 };
    expect(raySegmentIntersection(o, d, { x: 0, y: 1 }, { x: 5, y: 1 })).toBeNull();
    expect(raySegmentIntersection(o, d, { x: -5, y: -1 }, { x: -5, y: 1 })).toBeNull();
    expect(raySegmentIntersection(o, d, { x: 5, y: 1 }, { x: 5, y: 3 })).toBeNull();
    expect(raySegmentIntersection(o, d, { x: 5, y: -3 }, { x: 5, y: -1 })).toBeNull();
  });

  it('intersects a ray with a circle', () => {
    const o = { x: 0, y: 0 };
    const d = { x: 1, y: 0 };
    expect(rayCircleIntersection(o, d, { x: 10, y: 0 }, 2)).toBeCloseTo(8);
    expect(rayCircleIntersection(o, d, { x: 10, y: 1 }, 2)).toBeCloseTo(10 - Math.sqrt(3));
    expect(rayCircleIntersection(o, d, { x: 1, y: 0 }, 2)).toBe(0);
    expect(rayCircleIntersection(o, d, { x: -10, y: 0 }, 2)).toBeNull();
    expect(rayCircleIntersection(o, d, { x: 10, y: 3 }, 2)).toBeNull();
  });
});
