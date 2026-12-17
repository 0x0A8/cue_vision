/**
 * Sell-out rate (docs/SPEC.md §11.5).
 * Qualifying: turns ending in a miss (last shot pockets no legal ball, no foul, no scratch, the
 * rack is not over). Sold out: the next shooter's best P(make) on the resulting table ≥ 0.70,
 * using their sigma at that time. Not applicable in solo. Turns ending on a dry break are not
 * misses and do not qualify.
 */
import type { ShotFacts } from '../records.ts';
import { matchesShot, type StatsFilter } from './filters.ts';
import { proportionResult, type StatEvent } from './result.ts';
import { groupTurns } from './turns.ts';
import { SHOT_THRESHOLD, type StatResult, type StatsContext } from './types.ts';

export const SELLOUT_P = 0.7;
export const NOTE_SOLO = 'not applicable in solo';

/** A clean miss that hands the table over. */
export function isMiss(shot: ShotFacts): boolean {
  return (
    shot.type === 'shot' &&
    shot.format !== 'solo' &&
    !shot.scratch &&
    shot.fouls.length === 0 &&
    !shot.wonRack &&
    !shot.lostRack &&
    !shot.pocketed.some((id) => shot.legalAtStart.includes(id))
  );
}

export function computeSellout(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  ctx: StatsContext,
): StatResult {
  const events: StatEvent[] = [];
  for (const turn of groupTurns(shots)) {
    const last = turn.last;
    if (!matchesShot(filter, turn.first, ctx.now) || !isMiss(last)) continue;
    if (last.nextShooterSigmaDeg === null) continue;
    const p = ctx.bestP(last.after, last.legalNextForOpponent, last.nextShooterSigmaDeg);
    events.push({ t: last.timestamp, sessionId: last.sessionId, x: p >= SELLOUT_P ? 1 : 0 });
  }
  const soloOnly =
    filter.formats !== undefined &&
    filter.formats.length > 0 &&
    filter.formats.every((f) => f === 'solo');
  return soloOnly
    ? proportionResult(events, SHOT_THRESHOLD, { note: NOTE_SOLO })
    : proportionResult(events, SHOT_THRESHOLD);
}
