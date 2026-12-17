/**
 * Cluster detection for run-out opportunities (docs/SPEC.md §11.4).
 * A cluster is a pair of object balls closer than 1.5 ball diameters (centre to centre) where at
 * least one ball is a legal ball for the shooter or the 8; on an open table any object-ball pair
 * counts. The cue ball never forms a cluster.
 */
import type { BallId, BallObs, TableState } from '../types.ts';

/** Centre distance below which two balls are clustered, in ball diameters. */
export const CLUSTER_DISTANCE_D = 1.5;

/** Legal set containing both solids and stripes: open table (solo legal sets also qualify). */
export function isOpenTable(legal: readonly BallId[]): boolean {
  return legal.some((id) => id >= 1 && id <= 7) && legal.some((id) => id >= 9);
}

export function clusterPairs(
  state: TableState,
  legal: readonly BallId[],
  ballDiameter: number,
): [BallId, BallId][] {
  const open = isOpenTable(legal);
  const relevant = (b: BallObs): boolean => open || b.id === 8 || legal.includes(b.id);
  const limit = CLUSTER_DISTANCE_D * ballDiameter;
  const balls = state.balls.filter((b) => b.id !== 0);
  const pairs: [BallId, BallId][] = [];
  balls.forEach((a, i) => {
    for (const b of balls.slice(i + 1)) {
      if (!relevant(a) && !relevant(b)) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) < limit) pairs.push([a.id, b.id]);
    }
  });
  return pairs;
}

export function hasCluster(
  state: TableState,
  legal: readonly BallId[],
  ballDiameter: number,
): boolean {
  return clusterPairs(state, legal, ballDiameter).length > 0;
}
