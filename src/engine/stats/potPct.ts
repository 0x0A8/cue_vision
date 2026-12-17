/**
 * Pot % (docs/SPEC.md §11.1): the shooter's non-break shots; success = made (§9.2).
 * Safeties count as misses because intent is unknown.
 */
import type { ShotFacts } from '../records.ts';
import { filterShots, type StatsFilter } from './filters.ts';
import { proportionResult, type StatEvent } from './result.ts';
import { SHOT_THRESHOLD, type StatResult } from './types.ts';

/** Legal balls pocketed on a made shot (0 for misses, fouls and scratches). */
export function legalBallsPocketed(shot: ShotFacts): number {
  if (!shot.made) return 0;
  return shot.pocketed.filter((id) => shot.legalAtStart.includes(id)).length;
}

/**
 * secondary.totalPocketed: legal balls pocketed on the qualifying shots.
 * secondary.ballsPerShot: totalPocketed / n (absent when n = 0).
 */
export function computePotPct(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  now?: number,
): StatResult {
  const qualifying = filterShots(shots, filter, now).filter((s) => s.type !== 'break');
  const events: StatEvent[] = qualifying.map((s) => ({
    t: s.timestamp,
    sessionId: s.sessionId,
    x: s.made ? 1 : 0,
  }));
  let totalPocketed = 0;
  for (const s of qualifying) totalPocketed += legalBallsPocketed(s);
  const secondary: Record<string, number> = { totalPocketed };
  if (qualifying.length > 0) secondary['ballsPerShot'] = totalPocketed / qualifying.length;
  return proportionResult(events, SHOT_THRESHOLD, { secondary });
}
