/** Legal-ball sets and group helpers (SPEC §9.2 "Legal balls at shot start"). */
import type { Group } from '../../engine/records.ts';
import { ballKind, type BallId } from '../../engine/types.ts';

/** All object balls 1-15. */
export const OBJECT_BALLS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

export function groupOfBall(id: BallId): Group | null {
  const kind = ballKind(id);
  if (kind === 'solid') return 'solids';
  if (kind === 'stripe') return 'stripes';
  return null;
}

export function otherGroup(group: Group): Group {
  return group === 'solids' ? 'stripes' : 'solids';
}

/**
 * Legal balls for a side.
 * - solo: every object ball on the table;
 * - open table (group null): 1-7 and 9-15 on the table;
 * - assigned group: that group's balls on the table;
 * - nothing of the above left: the 8 (if on the table).
 */
export function legalBalls(
  onTable: readonly BallId[],
  group: Group | null,
  solo = false,
): readonly BallId[] {
  const objects = onTable.filter((id) => id !== 0);
  if (solo) return objects;
  const candidates = objects.filter((id) => {
    const g = groupOfBall(id);
    return g !== null && (group === null || g === group);
  });
  if (candidates.length > 0) return candidates;
  return objects.includes(8) ? [8] : [];
}

/**
 * Group earned by an open-table shot that pocketed `pocketed` (no foul): one group only assigns it;
 * both groups stay open, or with 'majority' the group with more balls (ties stay open).
 */
export function groupFromPocketed(
  pocketed: readonly BallId[],
  bothGroups: 'stayOpen' | 'majority',
): Group | null {
  const solids = pocketed.filter((id) => groupOfBall(id) === 'solids').length;
  const stripes = pocketed.filter((id) => groupOfBall(id) === 'stripes').length;
  if (solids > 0 && stripes === 0) return 'solids';
  if (stripes > 0 && solids === 0) return 'stripes';
  if (solids === 0 || bothGroups === 'stayOpen' || solids === stripes) return null;
  return solids > stripes ? 'solids' : 'stripes';
}
