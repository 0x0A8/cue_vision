import { closestParamOnSegment } from '../geometry/segment.ts';
import type { BallId, BallPos, Vec2 } from '../types.ts';

/**
 * The ball that blocks a circle sweeping from `from` to `to` (clearance 2R for ball/ball),
 * ignoring `excludeA` and `excludeB`. When several block, the one met first along the path
 * is returned. Null when the path is clear.
 */
export function firstBlocker(
  from: Vec2,
  to: Vec2,
  balls: readonly BallPos[],
  clearance: number,
  excludeA: BallId,
  excludeB: BallId,
): BallId | null {
  let best: BallId | null = null;
  let bestU = Infinity;
  const limit2 = (clearance - 1e-9) * (clearance - 1e-9);
  for (const ball of balls) {
    if (ball.id === excludeA || ball.id === excludeB) continue;
    const u = closestParamOnSegment(ball, from, to);
    const cx = from.x + (to.x - from.x) * u - ball.x;
    const cy = from.y + (to.y - from.y) * u - ball.y;
    if (cx * cx + cy * cy < limit2 && u < bestU) {
      best = ball.id;
      bestU = u;
    }
  }
  return best;
}
