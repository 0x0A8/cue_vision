/**
 * Shape quality (docs/SPEC.md §11.2): for each shot where the shooter continued (break
 * included), the best P(make) from the after-state over the shooter's next legal balls,
 * using the shooter's sigma at the time of the shot.
 */
import type { ShotFacts } from '../records.ts';
import { filterShots, type StatsFilter } from './filters.ts';
import { hexBin, type HexBin } from './heatmap.ts';
import { meanResult, sortEvents, type StatEvent } from './result.ts';
import { SHOT_THRESHOLD, type StatResult, type StatsContext } from './types.ts';

export interface ShapeResult extends StatResult {
  /** Cue-ball rest positions, 100 mm hex bins: mean shape quality and count per bin. */
  readonly heatmap: readonly HexBin[];
}

/** The shooter kept the table and has a next shot to play. */
export function shapeQualifies(shot: ShotFacts): boolean {
  return (
    shot.turnContinued && !shot.wonRack && !shot.lostRack && shot.legalNextForShooter.length > 0
  );
}

export function shapeOf(shot: ShotFacts, ctx: StatsContext): number {
  return ctx.bestP(shot.after, shot.legalNextForShooter, shot.sigmaAtShotDeg);
}

/** secondary.last: the most recent shape value (absent when n = 0). */
export function computeShape(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  ctx: StatsContext,
): ShapeResult {
  const points: { x: number; y: number; value: number }[] = [];
  const events: StatEvent[] = [];
  for (const s of filterShots(shots, filter, ctx.now)) {
    if (!shapeQualifies(s)) continue;
    const value = shapeOf(s, ctx);
    events.push({ t: s.timestamp, sessionId: s.sessionId, x: value });
    const cue = s.after.balls.find((b) => b.id === 0);
    if (cue) points.push({ x: cue.x, y: cue.y, value });
  }
  const last = sortEvents(events).at(-1);
  const secondary: Record<string, number> = last === undefined ? {} : { last: last.x };
  return { ...meanResult(events, SHOT_THRESHOLD, { secondary }), heatmap: hexBin(points) };
}
