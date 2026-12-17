/** Distance tolerance (mm) under which a ball counts as already touching a boundary. */
export const TOUCH_EPS = 1e-7;

/**
 * Earliest t in [0, T] at which f(t) = c0 + c1·t + c2·t² crosses from positive to negative
 * ("moves out through the boundary"). Starting on or past the boundary while heading out gives
 * t = 0. Uses the cancellation-free quadratic formula, so a vanishing c2 degrades to linear.
 */
export function firstDownCrossing(c0: number, c1: number, c2: number, T: number): number | null {
  if (c0 <= TOUCH_EPS && (c1 < 0 || (c1 === 0 && c2 < 0))) return 0;
  const disc = c1 * c1 - 4 * c2 * c0;
  if (disc < 0) return null;
  const q = -0.5 * (c1 + (c1 >= 0 ? 1 : -1) * Math.sqrt(disc));
  if (q === 0) return null;
  const r1 = q / c2;
  const r2 = c0 / q;
  const lo = Math.min(r1, r2);
  const hi = Math.max(r1, r2);
  for (const t of [lo, hi]) {
    if (t > 0 && t <= T && c1 + 2 * c2 * t < 0) return t;
  }
  return null;
}
