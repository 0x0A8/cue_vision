import type { Vec2 } from '../types.ts';

/**
 * Parameter u in [0, 1] of the point on segment a→b closest to p. A zero-length segment
 * returns 0.
 */
export function closestParamOnSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 0;
  const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const u = closestParamOnSegment(p, a, b);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

export function pointSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const c = closestPointOnSegment(p, a, b);
  return Math.hypot(p.x - c.x, p.y - c.y);
}

/**
 * Swept-circle blocking test: does a circle moving from a to b come strictly closer than
 * `clearance` to the point `obstacle`? For two balls of radius R the clearance is 2R. Exact
 * contact (distance equal to the clearance) does not block.
 */
export function sweptCircleBlocked(a: Vec2, b: Vec2, obstacle: Vec2, clearance: number): boolean {
  return pointSegmentDistance(obstacle, a, b) < clearance - 1e-9;
}

export interface RaySegmentHit {
  /** Distance along the (unit) ray direction. */
  readonly t: number;
  /** Parameter on the segment, 0 at a and 1 at b. */
  readonly u: number;
  readonly point: Vec2;
}

/**
 * Intersection of the ray origin + t·dir (t ≥ 0, dir a unit vector) with segment a→b.
 * Parallel or collinear configurations return null.
 */
export function raySegmentIntersection(
  origin: Vec2,
  dir: Vec2,
  a: Vec2,
  b: Vec2,
): RaySegmentHit | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const denom = dir.x * ey - dir.y * ex;
  if (Math.abs(denom) < 1e-12) return null;
  const wx = a.x - origin.x;
  const wy = a.y - origin.y;
  const t = (wx * ey - wy * ex) / denom;
  const u = (wx * dir.y - wy * dir.x) / denom;
  if (t < 0 || u < 0 || u > 1) return null;
  return { t, u, point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t } };
}

/**
 * Smallest t ≥ 0 at which the ray origin + t·dir (dir a unit vector) enters the circle of
 * `radius` around `centre`. A ray starting inside the circle returns 0. Misses return null.
 */
export function rayCircleIntersection(
  origin: Vec2,
  dir: Vec2,
  centre: Vec2,
  radius: number,
): number | null {
  const ox = origin.x - centre.x;
  const oy = origin.y - centre.y;
  const b = ox * dir.x + oy * dir.y;
  const c = ox * ox + oy * oy - radius * radius;
  if (c <= 0) return 0;
  if (b >= 0) return null;
  const disc = b * b - c;
  if (disc < 0) return null;
  return -b - Math.sqrt(disc);
}
