/**
 * Inferred pocket and signed aim error from a measured object-ball direction (SPEC §11.3).
 * Pure TS on engine geometry.
 */
import { angleBetween } from '../../engine/geometry/vec2.ts';
import { effectiveHalfWindow } from '../../engine/make/windows.ts';
import type { Pocket } from '../../engine/table/pockets.ts';
import type { Vec2 } from '../../engine/types.ts';

/** Wrap an angle to (−π, π]. */
export function wrapAngle(a: number): number {
  let x = a % (2 * Math.PI);
  if (x <= -Math.PI) x += 2 * Math.PI;
  else if (x > Math.PI) x -= 2 * Math.PI;
  return x;
}

export interface PocketInference {
  readonly pocket: Pocket;
  /** Measured direction minus the direction to the pocket's aim point, radians. */
  readonly offsetRad: number;
  /** Half-angle of the acceptance cone seen from the object ball, radians. */
  readonly halfWindowRad: number;
  /** The direction lies inside the acceptance cone. */
  readonly inside: boolean;
}

/**
 * The pocket whose acceptance cone (aim point ± w_eff, seen from the object ball) contains the
 * direction, else the one with the smallest angular distance to its window edge. Pockets more
 * than 90° off the direction are never chosen. Null if none qualifies.
 */
export function inferPocket(
  pockets: readonly Pocket[],
  object: Vec2,
  directionRad: number,
  ballRadius: number,
): PocketInference | null {
  let best: PocketInference | null = null;
  let bestScore = Infinity;
  for (const pocket of pockets) {
    const tx = pocket.aim.x - object.x;
    const ty = pocket.aim.y - object.y;
    const dist = Math.hypot(tx, ty);
    if (dist < 1) continue;
    const offset = wrapAngle(directionRad - Math.atan2(ty, tx));
    if (Math.abs(offset) > Math.PI / 2) continue;
    const psi = angleBetween({ x: tx, y: ty }, { x: -pocket.inward.x, y: -pocket.inward.y });
    const w = effectiveHalfWindow(pocket, psi, ballRadius);
    const half = Math.atan2(w, dist);
    const inside = Math.abs(offset) <= half;
    // Inside cones rank before every outside one; within each class, the smaller miss wins.
    const score = inside ? Math.abs(offset) - Math.PI : Math.abs(offset) - half;
    if (score < bestScore) {
      bestScore = score;
      best = { pocket, offsetRad: offset, halfWindowRad: half, inside };
    }
  }
  return best;
}

/**
 * Signed aim error, degrees: measured direction minus the ideal direction (object → aim
 * point), positive = overcut (rotated away from the cue-ball side: the ball was hit thinner
 * than intended) and negative = undercut. `cueDir` is the cue ball's
 * approach direction at contact. For a straight-in ideal shot any error makes the cut angle
 * larger, so it counts as overcut.
 */
export function signedAimErrorDeg(directionRad: number, idealRad: number, cueDir: Vec2): number {
  const err = wrapAngle(directionRad - idealRad);
  const cr = cueDir.x * Math.sin(idealRad) - cueDir.y * Math.cos(idealRad);
  const side = cr > 0 ? 1 : cr < 0 ? -1 : Math.sign(err);
  return (err * side * 180) / Math.PI;
}

/** Cut angle between the cue approach direction and a direction (radians, 0..π). */
export function cutAngle(cueDir: Vec2, directionRad: number): number {
  return angleBetween(cueDir, { x: Math.cos(directionRad), y: Math.sin(directionRad) });
}
