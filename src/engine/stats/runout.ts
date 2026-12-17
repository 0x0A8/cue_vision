/**
 * Run-out conversion (docs/SPEC.md §11.4).
 * Opportunity: a turn that starts with the shooter's full group on the table (all 7) or an open
 * table, and no clusters. A break turn whose breaker continues is evaluated on the post-break
 * state. Conversion: the shooter wins the rack within that turn.
 */
import type { ShotFacts } from '../records.ts';
import type { BallId, TableState } from '../types.ts';
import { hasCluster, isOpenTable } from './clusters.ts';
import { matchesShot, type StatsFilter } from './filters.ts';
import { proportionResult, type StatEvent } from './result.ts';
import { groupTurns, type Turn } from './turns.ts';
import { RACK_THRESHOLD, type StatResult, type StatsContext } from './types.ts';

const SOLIDS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7];
const STRIPES: readonly BallId[] = [9, 10, 11, 12, 13, 14, 15];

/** The legal set is exactly one group and all seven of its balls are on the table. */
export function fullGroupOnTable(state: TableState, legal: readonly BallId[]): boolean {
  if (legal.length === 0) return false;
  const group = legal.every((id) => SOLIDS.includes(id))
    ? SOLIDS
    : legal.every((id) => STRIPES.includes(id))
      ? STRIPES
      : null;
  if (group === null) return false;
  return group.every((id) => state.balls.some((b) => b.id === id));
}

/** Where the turn really starts: after the break when the breaker continued. */
export function turnStart(turn: Turn): { state: TableState; legal: readonly BallId[] } | null {
  const first = turn.first;
  if (first.type !== 'break') return { state: first.before, legal: first.legalAtStart };
  if (!first.turnContinued || first.wonRack || first.lostRack) return null;
  return { state: first.after, legal: first.legalNextForShooter };
}

export function isRunoutOpportunity(turn: Turn, ballDiameter: number): boolean {
  const start = turnStart(turn);
  if (start === null) return false;
  if (!isOpenTable(start.legal) && !fullGroupOnTable(start.state, start.legal)) return false;
  return !hasCluster(start.state, start.legal, ballDiameter);
}

export function computeRunout(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  ctx: StatsContext,
): StatResult {
  const diameter = 2 * ctx.table.ballRadius;
  const events: StatEvent[] = groupTurns(shots)
    .filter((t) => matchesShot(filter, t.first, ctx.now) && isRunoutOpportunity(t, diameter))
    .map((t) => ({ t: t.first.timestamp, sessionId: t.sessionId, x: t.last.wonRack ? 1 : 0 }));
  return proportionResult(events, RACK_THRESHOLD);
}
