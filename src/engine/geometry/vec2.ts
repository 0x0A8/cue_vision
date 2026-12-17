import type { Vec2 } from '../types.ts';

export const vec = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
/** z-component of the 3D cross product (a.x, a.y, 0) × (b.x, b.y, 0). */
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const length = (a: Vec2): number => Math.hypot(a.x, a.y);
export const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Unit vector in the direction of `a`. Throws on the zero vector, which is always a caller bug. */
export function normalize(a: Vec2): Vec2 {
  const len = length(a);
  if (len === 0) throw new Error('cannot normalize zero vector');
  return { x: a.x / len, y: a.y / len };
}

/** Rotate 90° counter-clockwise. */
export const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });

/** Unsigned angle between two vectors, in radians [0, π]. atan2 form stays accurate near 0 and π. */
export function angleBetween(a: Vec2, b: Vec2): number {
  return Math.atan2(Math.abs(cross(a, b)), dot(a, b));
}

/** Rotate counter-clockwise by `angle` radians. */
export function rotate(a: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}
