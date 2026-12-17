/**
 * Occluder rule for change components (SPEC §6.5): a person's arm, hand or cue reaches over
 * the rail, so its change region touches the rail band; a cue stick inside the table is a
 * long thin bar. Balls never touch the band (pocket mouths are excluded from it).
 */
import { momentsOf, type Component } from './components.ts';

export interface OccluderParams {
  /** Single-ball footprint area, px. */
  readonly ballAreaPx: number;
  /** Ball diameter, px. */
  readonly ballDiamPx: number;
  readonly tau: number;
}

/** Is a change component an occluder (arm over the rail, cue stick, hand)? */
export function isOccluderComponent(c: Component, p: OccluderParams): boolean {
  if (c.band >= 3 && c.area >= 0.5 * p.ballAreaPx) return true;
  if (c.area < 2 * p.ballAreaPx) return false;
  const m = momentsOf(c);
  // A bar of length L has a major-axis SD of L/√12.
  const length = m.major * Math.sqrt(12);
  return m.minor > 0 && m.major / m.minor > 3.5 && length > 3 * p.ballDiamPx;
}
