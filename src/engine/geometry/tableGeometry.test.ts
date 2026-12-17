import { describe, expect, it } from 'vitest';
import { createTableSpec } from '../table/spec.ts';
import {
  CAPTURE_DEPTH_FRACTION,
  insideBallRegion,
  pocketDepth,
  tableGeometry,
} from './tableGeometry.ts';

const spec = createTableSpec('9ft');
const R = spec.ballRadius;
const hx = spec.length / 2;
const hy = spec.width / 2;

describe('tableGeometry', () => {
  it('is cached per spec', () => {
    expect(tableGeometry(spec)).toBe(tableGeometry(spec));
    expect(tableGeometry(createTableSpec('9ft'))).not.toBe(tableGeometry(spec));
  });

  it('insets the cushion lines by R and lists jaws and capture lines', () => {
    const g = tableGeometry(spec);
    expect(g.rails).toHaveLength(6);
    expect(g.jaws).toHaveLength(12);
    expect(g.captures).toHaveLength(6);
    const head = g.rails.find((r) => r.id === 'head');
    expect(head?.a.x).toBeCloseTo(-hx + R);
    expect(head?.length).toBeCloseTo(spec.width - 2 * (spec.cornerMouth / Math.SQRT2));
    expect(g.captures[0]?.captureDepth).toBeCloseTo(-CAPTURE_DEPTH_FRACTION * R);
    expect(g.halfX).toBeCloseTo(hx - R);
    expect(g.halfY).toBeCloseTo(hy - R);
  });

  it('measures signed depth from a pocket mouth', () => {
    const side = tableGeometry(spec).pockets.find((p) => p.id === 'sideLeft');
    expect(side).toBeDefined();
    if (side === undefined) return;
    expect(pocketDepth(side, { x: 0, y: hy - 10 })).toBeCloseTo(10);
    expect(pocketDepth(side, { x: 0, y: hy + 10 })).toBeCloseTo(-10);
  });
});

describe('insideBallRegion', () => {
  const g = tableGeometry(spec);
  it('accepts the inset rectangle and rejects cushion overlaps', () => {
    expect(insideBallRegion(g, { x: 0, y: 0 })).toBe(true);
    expect(insideBallRegion(g, { x: hx - R, y: 0 })).toBe(true);
    expect(insideBallRegion(g, { x: hx - R + 1, y: 0 })).toBe(false);
    expect(insideBallRegion(g, { x: 0, y: -hy })).toBe(true);
    expect(insideBallRegion(g, { x: 300, y: hy - R / 2 })).toBe(false);
  });

  it('accepts pocket openings up to the capture line, between the jaws', () => {
    expect(insideBallRegion(g, { x: 0, y: hy })).toBe(true);
    expect(insideBallRegion(g, { x: 0, y: hy + 0.6 * R })).toBe(false);
    expect(insideBallRegion(g, { x: spec.sideMouth / 2, y: hy })).toBe(false);
    expect(insideBallRegion(g, { x: hx - 30, y: hy - 30 })).toBe(true);
  });
});
