import { describe, expect, it } from 'vitest';
import { clampToTable, placeBall, pocketAt, removeBall } from './placement.ts';
import { createTableSpec } from './spec.ts';

const t = createTableSpec('9ft');
const R = t.ballRadius;

describe('placement', () => {
  it('clamps to the playable area', () => {
    expect(clampToTable(t, { x: 5000, y: -5000 })).toEqual({
      x: t.length / 2 - R,
      y: -(t.width / 2 - R),
    });
  });

  it('finds pockets near the mouth only', () => {
    expect(pocketAt(t, { x: t.length / 2, y: t.width / 2 })?.id).toBe('footLeft');
    expect(pocketAt(t, { x: 0, y: -t.width / 2 - 10 })?.id).toBe('sideRight');
    expect(pocketAt(t, { x: 0, y: 0 })).toBeNull();
  });

  it('pushes a ball out of overlaps and keeps ids sorted', () => {
    const s0 = { balls: [{ id: 1 as const, x: 0, y: 0, confidence: 1 }] };
    const s1 = placeBall(t, s0, 0, { x: 10, y: 0 });
    const cue = s1.balls.find((b) => b.id === 0);
    expect(cue).toBeDefined();
    expect(Math.hypot((cue?.x ?? 0) - 0, cue?.y ?? 0)).toBeGreaterThanOrEqual(2 * R);
    expect(s1.balls.map((b) => b.id)).toEqual([0, 1]);
    // Exactly coincident centres are pushed along +x.
    const s2 = placeBall(t, s0, 2, { x: 0, y: 0 });
    expect(s2.balls.find((b) => b.id === 2)?.x).toBeGreaterThan(2 * R - 1);
    // Moving an existing ball keeps its confidence.
    const s3 = placeBall(t, { balls: [{ id: 3, x: 0, y: 0, confidence: 0.4 }] }, 3, {
      x: 100,
      y: 100,
    });
    expect(s3.balls[0]?.confidence).toBe(0.4);
  });

  it('removes balls', () => {
    expect(removeBall({ balls: [{ id: 1, x: 0, y: 0, confidence: 1 }] }, 1).balls).toEqual([]);
  });
});
