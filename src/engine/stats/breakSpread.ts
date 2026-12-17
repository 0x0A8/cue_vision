/**
 * Break spread (docs/SPEC.md §11.6): after each break shot, the mean nearest-neighbour
 * distance (mm) over all balls still on the table, cue ball included. Per-rack stat.
 */
import type { ShotFacts } from '../records.ts';
import type { TableState } from '../types.ts';
import { filterShots, type StatsFilter } from './filters.ts';
import { meanResult, type StatEvent } from './result.ts';
import { RACK_THRESHOLD, type StatResult } from './types.ts';

/** Mean nearest-neighbour distance, or null with fewer than two balls on the table. */
export function meanNearestNeighbour(state: TableState): number | null {
  const balls = state.balls;
  if (balls.length < 2) return null;
  let sum = 0;
  for (const a of balls) {
    let best = Infinity;
    for (const b of balls) {
      if (b === a) continue;
      best = Math.min(best, Math.hypot(a.x - b.x, a.y - b.y));
    }
    sum += best;
  }
  return sum / balls.length;
}

/**
 * secondary.ballsMadeTotal: object balls pocketed on the qualifying breaks;
 * secondary.ballsMadePerBreak: the same per break (absent when n = 0).
 */
export function computeBreakSpread(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  now?: number,
): StatResult {
  const events: StatEvent[] = [];
  let ballsMadeTotal = 0;
  for (const s of filterShots(shots, filter, now)) {
    if (s.type !== 'break') continue;
    const spread = meanNearestNeighbour(s.after);
    if (spread === null) continue;
    events.push({ t: s.timestamp, sessionId: s.sessionId, x: spread });
    ballsMadeTotal += s.pocketed.filter((id) => id !== 0).length;
  }
  const secondary: Record<string, number> = { ballsMadeTotal };
  if (events.length > 0) secondary['ballsMadePerBreak'] = ballsMadeTotal / events.length;
  return meanResult(events, RACK_THRESHOLD, { secondary });
}
