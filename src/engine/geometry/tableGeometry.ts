import { computeCushions, type CushionId } from '../table/cushions.ts';
import { computePockets, type Pocket } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';

/**
 * Ball-centre collision geometry derived from a TableSpec, shared by the make model and the
 * physics. Cushion noses are segments between jaw points; a ball touches one when its centre
 * comes within R of it, so the ball-centre boundary is each segment inset by R plus a circle
 * of radius R around every jaw point (the capsule ends).
 */

/** A ball is pocketed once its centre crosses the mouth line by more than this × R (SPEC §4.2). */
export const CAPTURE_DEPTH_FRACTION = 0.5;

export interface RailLine {
  readonly id: CushionId;
  /** Start of the ball-centre line (jaw a moved inward by R). */
  readonly a: Vec2;
  /** Unit vector from a towards b along the cushion. */
  readonly tangent: Vec2;
  readonly length: number;
  /** Unit normal into the table. */
  readonly inward: Vec2;
}

export interface PocketCapture {
  readonly pocket: Pocket;
  /** Unit vector along the mouth line (jaw 0 → jaw 1). */
  readonly tangent: Vec2;
  /** Signed depth (along the pocket's inward normal) below which the ball is captured. */
  readonly captureDepth: number;
}

export interface TableGeometry {
  readonly spec: TableSpec;
  readonly ballRadius: number;
  readonly pockets: readonly Pocket[];
  readonly rails: readonly RailLine[];
  readonly jaws: readonly Vec2[];
  readonly captures: readonly PocketCapture[];
  /** Half extents of the rectangle the ball centre may occupy away from the pockets. */
  readonly halfX: number;
  readonly halfY: number;
}

const cache = new WeakMap<TableSpec, TableGeometry>();

/** Cached per TableSpec object (specs are immutable). */
export function tableGeometry(spec: TableSpec): TableGeometry {
  const hit = cache.get(spec);
  if (hit !== undefined) return hit;
  const r = spec.ballRadius;
  const pockets = computePockets(spec);
  const cushions = computeCushions(spec);
  const rails = cushions.map((c): RailLine => {
    const dx = c.b.x - c.a.x;
    const dy = c.b.y - c.a.y;
    const length = Math.hypot(dx, dy);
    return {
      id: c.id,
      a: { x: c.a.x + c.inward.x * r, y: c.a.y + c.inward.y * r },
      tangent: { x: dx / length, y: dy / length },
      length,
      inward: c.inward,
    };
  });
  const jaws = pockets.flatMap((p) => [p.jaws[0], p.jaws[1]]);
  const captures = pockets.map((pocket): PocketCapture => {
    const [j0, j1] = pocket.jaws;
    return {
      pocket,
      tangent: { x: (j1.x - j0.x) / pocket.width, y: (j1.y - j0.y) / pocket.width },
      captureDepth: -CAPTURE_DEPTH_FRACTION * r,
    };
  });
  const geom: TableGeometry = {
    spec,
    ballRadius: r,
    pockets,
    rails,
    jaws,
    captures,
    halfX: spec.length / 2 - r,
    halfY: spec.width / 2 - r,
  };
  cache.set(spec, geom);
  return geom;
}

/** Signed depth of p along the pocket's inward normal, measured from the mouth line. */
export function pocketDepth(pocket: Pocket, p: Vec2): number {
  return (p.x - pocket.mouth.x) * pocket.inward.x + (p.y - pocket.mouth.y) * pocket.inward.y;
}

/**
 * Whether a ball centre at p is a legal resting/contact position: inside the rectangle inset
 * by R from the cushion noses, or within a pocket opening (between the jaws, no more than 2R
 * in front of the mouth line and not yet captured).
 */
export function insideBallRegion(geom: TableGeometry, p: Vec2, eps = 1e-6): boolean {
  if (Math.abs(p.x) <= geom.halfX + eps && Math.abs(p.y) <= geom.halfY + eps) return true;
  const r = geom.ballRadius;
  for (const cap of geom.captures) {
    const depth = pocketDepth(cap.pocket, p);
    if (depth < cap.captureDepth || depth > 2 * r) continue;
    const lateral =
      (p.x - cap.pocket.mouth.x) * cap.tangent.x + (p.y - cap.pocket.mouth.y) * cap.tangent.y;
    if (Math.abs(lateral) <= cap.pocket.width / 2 - r + eps) return true;
  }
  return false;
}
