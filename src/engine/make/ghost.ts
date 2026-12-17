import { distance, normalize, scale, sub, angleBetween } from '../geometry/vec2.ts';
import type { Vec2 } from '../types.ts';

export interface GhostGeometry {
  /** Where the cue ball centre must be at contact. */
  readonly ghost: Vec2;
  /** Unit direction the object ball must travel (object → aim point). */
  readonly objectDir: Vec2;
  /** Unit direction the cue ball travels (cue → ghost). */
  readonly cueDir: Vec2;
  /** Cut angle φ in radians: angle between cueDir and objectDir. */
  readonly cutAngle: number;
  /** Cue ball travel to contact, D_c. */
  readonly cueDistance: number;
  /** Object ball travel to the aim point, D_o. */
  readonly objectDistance: number;
}

/**
 * Ghost-ball geometry for sending `object` towards `aim` with the cue ball at `cue`.
 * Returns null if the configuration is degenerate (balls overlapping the ghost position).
 */
export function ghostGeometry(
  cue: Vec2,
  object: Vec2,
  aim: Vec2,
  ballRadius: number,
): GhostGeometry | null {
  const toAim = sub(aim, object);
  const objectDistance = Math.hypot(toAim.x, toAim.y);
  if (objectDistance === 0) return null;
  const objectDir = scale(toAim, 1 / objectDistance);
  const ghost = sub(object, scale(objectDir, 2 * ballRadius));
  const cueDistance = distance(cue, ghost);
  if (cueDistance < 1e-6) return null;
  const cueDir = normalize(sub(ghost, cue));
  return {
    ghost,
    objectDir,
    cueDir,
    cutAngle: angleBetween(cueDir, objectDir),
    cueDistance,
    objectDistance,
  };
}
