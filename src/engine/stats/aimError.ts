/**
 * Aim error (docs/SPEC.md §11.3), from Phase 6 motion-tracking measurements.
 * value = mean signed error in degrees (bias, + overcut); secondary.sd = sample SD (precision).
 * Errors with |error| > 6° are likely safeties or wrong pocket inferences and are excluded.
 */
import type { ShotFacts } from '../records.ts';
import { filterShots, type StatsFilter } from './filters.ts';
import { meanResult, type StatEvent } from './result.ts';
import { SHOT_THRESHOLD, type StatResult } from './types.ts';

export const AIM_EXCLUDE_DEG = 6;
export const NOTE_NEEDS_TRACKING = 'needs motion tracking';
export const NOTE_ALL_EXCLUDED = 'all measurements exceed the 6° exclusion limit';

/**
 * secondary: measured (shots with a measurement), excluded (|error| > 6°), sd (when n ≥ 2).
 */
export function computeAimError(
  shots: readonly ShotFacts[],
  filter: StatsFilter,
  now?: number,
): StatResult {
  let measured = 0;
  const events: StatEvent[] = [];
  for (const s of filterShots(shots, filter, now)) {
    if (s.aim === null || s.type === 'break') continue;
    measured += 1;
    if (Math.abs(s.aim.aimErrorDeg) > AIM_EXCLUDE_DEG) continue;
    events.push({ t: s.timestamp, sessionId: s.sessionId, x: s.aim.aimErrorDeg });
  }
  const secondary: Record<string, number> = { measured, excluded: measured - events.length };
  if (events.length >= 2) {
    const m = events.reduce((acc, e) => acc + e.x, 0) / events.length;
    const ss = events.reduce((acc, e) => acc + (e.x - m) ** 2, 0);
    secondary['sd'] = Math.sqrt(ss / (events.length - 1));
  }
  if (events.length > 0) return meanResult(events, SHOT_THRESHOLD, { secondary });
  return meanResult(events, SHOT_THRESHOLD, {
    secondary,
    note: measured === 0 ? NOTE_NEEDS_TRACKING : NOTE_ALL_EXCLUDED,
  });
}
