import { tableGeometry } from '../geometry/tableGeometry.ts';
import { bestShotProbability } from '../make/evaluate.ts';
import { tableLandmarks } from '../table/landmarks.ts';
import type { BallObs, TableState, Vec2 } from '../types.ts';
import { recommend } from './recommend.ts';
import type { Recommendation, RecommendContext } from './types.ts';

/** Grid pitch for cue ball placement, mm (SPEC §7.4). */
export const BALL_IN_HAND_GRID_MM = 40;
/** The best placements by raw P(make) that get a full (position-aware) recommendation. */
const REFINE_COUNT = 5;
/** Extra gap kept between the placed cue ball and other balls, mm. */
const PLACEMENT_GAP_MM = 0.5;

export interface BallInHandResult {
  /** Where to put the cue ball (shown as a ghost cue ball). */
  readonly placement: Vec2;
  /** Best raw P(make) from the placement. */
  readonly pBest: number;
  /** Recommendations from that placement (may be empty if nothing is makeable). */
  readonly recommendations: Recommendation[];
}

/** Grid points on multiples of the pitch, inside the allowed area, not touching any ball. */
export function placementCandidates(state: TableState, ctx: RecommendContext): Vec2[] {
  const geom = tableGeometry(ctx.table);
  const others = state.balls.filter((b) => b.id !== 0);
  const minD2 = (2 * geom.ballRadius + PLACEMENT_GAP_MM) ** 2;
  const xMax =
    ctx.behindHeadString === true
      ? Math.min(geom.halfX, tableLandmarks(ctx.table).headStringX)
      : geom.halfX;
  const g = BALL_IN_HAND_GRID_MM;
  const out: Vec2[] = [];
  for (let i = Math.ceil(-geom.halfX / g); i * g <= xMax; i++) {
    for (let j = Math.ceil(-geom.halfY / g); j * g <= geom.halfY; j++) {
      const p = { x: i * g, y: j * g };
      if (others.every((b) => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 >= minD2)) out.push(p);
    }
  }
  return out;
}

/**
 * Ball-in-hand placement: score every grid point by the best P(make) from there, then run
 * the full recommender on the best few and keep the placement with the top score.
 * Null only when no grid point is free.
 */
export function recommendBallInHand(
  state: TableState,
  ctx: RecommendContext,
): BallInHandResult | null {
  const others: BallObs[] = state.balls.filter((b) => b.id !== 0);
  const withCue = (p: Vec2): TableState => ({
    balls: [...others, { id: 0, x: p.x, y: p.y, confidence: 1 }],
  });
  const params = {
    ...ctx.make,
    ...(ctx.model === undefined ? {} : { model: ctx.model.make }),
  };
  const scored = placementCandidates(state, ctx).map((placement, index) => ({
    placement,
    index,
    p: bestShotProbability(ctx.table, withCue(placement), ctx.legal, ctx.sigmaAimDeg, params).p,
  }));
  scored.sort((a, b) => b.p - a.p || a.index - b.index);
  let best: BallInHandResult | null = null;
  let bestScore = -Infinity;
  for (const cand of scored.slice(0, REFINE_COUNT)) {
    const recommendations = recommend(withCue(cand.placement), ctx);
    const score = recommendations[0]?.score ?? 0;
    if (score > bestScore) {
      bestScore = score;
      best = { placement: cand.placement, pBest: cand.p, recommendations };
    }
  }
  return best;
}
