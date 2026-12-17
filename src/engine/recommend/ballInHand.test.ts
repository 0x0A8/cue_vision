import { describe, expect, it } from 'vitest';
import { liteMakeModel } from '../make/probability.ts';
import { litePhysicsModel } from '../physics/model.ts';
import { createTableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState } from '../types.ts';
import { BALL_IN_HAND_GRID_MM, placementCandidates, recommendBallInHand } from './ballInHand.ts';
import type { RecommendContext } from './types.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const ball = (id: BallId, x: number, y: number): BallObs => ({ id, x, y, confidence: 1 });
const ctx = (
  legal: readonly BallId[],
  extra: Partial<RecommendContext> = {},
): RecommendContext => ({
  table,
  legal,
  nextLegal: (p) => ({ legal: legal.filter((b) => b !== p), winsGame: false }),
  sigmaAimDeg: 0.6,
  ...extra,
});
const state: TableState = {
  balls: [ball(0, 0, 0), ball(1, 600, 200), ball(2, -700, -300), ball(9, 200, -100)],
};

describe('placementCandidates', () => {
  it('lies on the 40 mm grid, on the table, clear of other balls', () => {
    const cands = placementCandidates(state, ctx([1]));
    expect(cands.length).toBeGreaterThan(1000);
    for (const p of cands) {
      expect(Math.abs(p.x % BALL_IN_HAND_GRID_MM)).toBe(0);
      expect(Math.abs(p.y % BALL_IN_HAND_GRID_MM)).toBe(0);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(table.length / 2 - R);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(table.width / 2 - R);
      for (const b of state.balls.filter((q) => q.id !== 0)) {
        expect(Math.hypot(b.x - p.x, b.y - p.y)).toBeGreaterThan(2 * R);
      }
    }
    // The cue ball's old spot is free to reuse.
    expect(cands).toContainEqual({ x: 0, y: 0 });
  });

  it('restricts to behind the head string when asked', () => {
    const cands = placementCandidates(state, ctx([1], { behindHeadString: true }));
    expect(cands.every((p) => p.x <= -table.length / 4)).toBe(true);
  });
});

describe('recommendBallInHand', () => {
  it('places the cue ball for a high-scoring shot', () => {
    const res = recommendBallInHand(state, ctx([1, 2]));
    expect(res).not.toBeNull();
    if (res === null) return;
    expect(res.pBest).toBeGreaterThan(0.5);
    const top = res.recommendations[0];
    expect(top).toBeDefined();
    expect(top?.aimLine.from).toEqual(res.placement);
    expect([1, 2]).toContain(top?.targetBall);
  });

  it('honours the kitchen restriction and a custom make model', () => {
    const res = recommendBallInHand(
      state,
      ctx([1, 2], {
        behindHeadString: true,
        model: { physics: litePhysicsModel, make: liteMakeModel },
      }),
    );
    expect(res?.placement.x).toBeLessThanOrEqual(-table.length / 4);
  });

  it('returns a placement with no recommendations when nothing is legal', () => {
    const res = recommendBallInHand(state, ctx([]));
    expect(res?.recommendations).toEqual([]);
    expect(res?.pBest).toBe(0);
  });

  it('returns null when no grid point is free', () => {
    const tiny = createTableSpec('custom', { length: 300, width: 200 });
    const blocked: TableState = { balls: [ball(1, -100, 0), ball(2, 0, 0), ball(3, 100, 0)] };
    expect(recommendBallInHand(blocked, { ...ctx([1]), table: tiny })).toBeNull();
  });
});
