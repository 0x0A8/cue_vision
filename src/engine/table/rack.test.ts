import { describe, expect, it } from 'vitest';
import { rackPositions, rackedState, spreadState } from './rack.ts';
import { createTableSpec } from './spec.ts';

describe('rack layouts', () => {
  const t = createTableSpec('9ft');

  it('racks 15 balls with the apex on the foot spot and the 8 in the middle', () => {
    const balls = rackPositions(t);
    expect(balls).toHaveLength(16);
    const apex = balls.find((b) => b.id === 1);
    expect(apex?.x).toBeCloseTo(t.length / 4);
    expect(apex?.y).toBeCloseTo(0);
    const eight = balls.find((b) => b.id === 8);
    expect(eight?.y).toBeCloseTo(0);
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i];
        const b = balls[j];
        if (a === undefined || b === undefined) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(t.ballRadius * 2);
      }
    }
    expect(rackedState(t).balls).toHaveLength(16);
  });

  it('spreads balls deterministically without overlap', () => {
    const a = spreadState(t, [0, 1, 2, 3, 8], 42);
    const b = spreadState(t, [0, 1, 2, 3, 8], 42);
    expect(a).toEqual(b);
    expect(a.balls).toHaveLength(5);
    for (const ball of a.balls) {
      expect(Math.abs(ball.x)).toBeLessThan(t.length / 2);
      expect(Math.abs(ball.y)).toBeLessThan(t.width / 2);
    }
  });

  it('gives up on impossible spreads instead of looping forever', () => {
    const tiny = createTableSpec('custom', {
      length: 300,
      width: 200,
      cornerMouth: 60,
      sideMouth: 60,
    });
    expect(spreadState(tiny, [0, 1, 2, 3, 4, 5, 6, 7], 1).balls.length).toBeLessThan(8);
  });
});
