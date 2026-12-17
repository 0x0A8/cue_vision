/** Shot inference from before/after rest snapshots (SPEC §9.2). */
import type { BallId, TableState } from '../../engine/types.ts';
import type { ResolvedCorrections } from './corrections.ts';

export interface InferredShot {
  /** Balls on the table when the shot started (cue included when seen). */
  readonly onTableBefore: readonly BallId[];
  /** Balls on the table after the shot (cue excluded after a scratch). */
  readonly onTableAfter: readonly BallId[];
  /** Object balls pocketed on this shot, ascending (the cue ball is reported by `scratch`). */
  readonly pocketed: readonly BallId[];
  /** Cue ball absent after the shot (pocketed or off the table). */
  readonly scratch: boolean;
}

const asc = (a: BallId, b: BallId): number => a - b;

function idsOf(state: TableState): Set<BallId> {
  return new Set(state.balls.map((b) => b.id));
}

/**
 * @param removed object balls already pocketed earlier in the rack; a re-detected phantom of one
 *   of them is ignored, so it can never be "pocketed" twice.
 */
export function inferShot(
  before: TableState,
  after: TableState,
  corrections: ResolvedCorrections,
  removed: ReadonlySet<BallId> = new Set(),
): InferredShot {
  const beforeIds = idsOf(before);
  const afterIds = idsOf(after);
  for (const id of removed) {
    beforeIds.delete(id);
    afterIds.delete(id);
  }
  const pocketed = new Set<BallId>([...beforeIds].filter((id) => id !== 0 && !afterIds.has(id)));
  if (corrections.eightOffTable && !removed.has(8)) pocketed.add(8);
  const stillOnTable = new Set<BallId>();
  for (const [id, isPocketed] of corrections.markedPocketed) {
    if (id === 0 || removed.has(id)) continue;
    if (isPocketed) {
      pocketed.add(id);
    } else {
      pocketed.delete(id);
      stillOnTable.add(id);
    }
  }
  const cueMark = corrections.markedPocketed.get(0);
  const scratch = cueMark ?? !afterIds.has(0);

  const onTableBefore = new Set<BallId>([...beforeIds, ...pocketed, ...stillOnTable]);
  const onTableAfter = new Set<BallId>([...afterIds, ...stillOnTable]);
  for (const id of pocketed) onTableAfter.delete(id);
  if (scratch) onTableAfter.delete(0);
  else onTableAfter.add(0);

  return {
    onTableBefore: [...onTableBefore].sort(asc),
    onTableAfter: [...onTableAfter].sort(asc),
    pocketed: [...pocketed].sort(asc),
    scratch,
  };
}
