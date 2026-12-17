/**
 * Anchored line fits for the object-ball direction (SPEC §6.8). The ball starts from a
 * precisely known rest position, so the line is constrained through that anchor and only its
 * angle is estimated: the principal axis of the anchored scatter of track centroids, fused with
 * per-frame motion-blur streak axes. Pure TS.
 */
import type { Vec2 } from '../../engine/types.ts';

export interface DirSample {
  readonly x: number;
  readonly y: number;
  /** Weight of the centroid (default 1). */
  readonly w?: number;
  /** Motion-blur streak axis of this frame's blob (radians, π-periodic) and its length, mm. */
  readonly streak?: { readonly angle: number; readonly length: number } | null;
}

export interface DirectionFit {
  /** Direction of travel from the anchor, radians in table coordinates. */
  readonly angle: number;
  /** Weighted RMS perpendicular residual of the centroids, mm. */
  readonly rms: number;
  /** Largest distance of a sample from the anchor along the fitted direction, mm. */
  readonly span: number;
  readonly n: number;
}

/** Relative weight of a streak axis of length L versus a centroid at distance L. */
export const STREAK_WEIGHT = 0.25;

/**
 * Direction through `anchor` that minimises the weighted squared perpendicular distances of
 * the samples (anchored total least squares), with streak axes added to the scatter matrix as
 * κ·L²·u uᵀ. Returns null with fewer than one usable sample.
 */
export function anchoredDirection(
  anchor: Vec2,
  samples: readonly DirSample[],
  streakWeight = STREAK_WEIGHT,
): DirectionFit | null {
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let mx = 0;
  let my = 0;
  let wsum = 0;
  for (const s of samples) {
    const w = s.w ?? 1;
    const dx = s.x - anchor.x;
    const dy = s.y - anchor.y;
    sxx += w * dx * dx;
    sxy += w * dx * dy;
    syy += w * dy * dy;
    mx += w * dx;
    my += w * dy;
    wsum += w;
    const st = s.streak;
    if (st && st.length > 0) {
      const k = streakWeight * st.length * st.length * w;
      const c = Math.cos(st.angle);
      const sn = Math.sin(st.angle);
      sxx += k * c * c;
      sxy += k * c * sn;
      syy += k * sn * sn;
    }
  }
  if (wsum <= 0 || sxx + syy <= 1e-12) return null;
  // Principal eigenvector of [[sxx, sxy], [sxy, syy]].
  let angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ux = Math.cos(angle);
  let uy = Math.sin(angle);
  if (ux * mx + uy * my < 0) {
    ux = -ux;
    uy = -uy;
    angle = Math.atan2(uy, ux);
  }
  let r2 = 0;
  let span = 0;
  for (const s of samples) {
    const w = s.w ?? 1;
    const dx = s.x - anchor.x;
    const dy = s.y - anchor.y;
    const perp = -uy * dx + ux * dy;
    r2 += w * perp * perp;
    span = Math.max(span, ux * dx + uy * dy);
  }
  return { angle, rms: Math.sqrt(r2 / wsum), span, n: samples.length };
}

export interface SegmentOptions {
  /** Span needed before deviations are tested, mm (default 60). */
  readonly minSpanForTest?: number;
  /** Smallest residual that counts as a deviation, mm (default 5). */
  readonly minResidual?: number;
  /** Deviation threshold in RMS residuals of the fit so far (default 4). */
  readonly sigmas?: number;
}

/**
 * Length of the straight initial segment of a time-ordered track leaving `anchor`: points are
 * added while they stay on the anchored line fitted to the points before them. The segment
 * ends at the first point whose residual jumps above max(minResidual, sigmas·rms) when the
 * following point confirms it (or it is the last point), or when the ball stops progressing
 * along the line (a rebound). Returns the number of points in the segment.
 */
export function straightSegmentLength(
  anchor: Vec2,
  samples: readonly DirSample[],
  opts: SegmentOptions = {},
): number {
  const minSpan = opts.minSpanForTest ?? 60;
  const minRes = opts.minResidual ?? 5;
  const k = opts.sigmas ?? 4;
  let fit: DirectionFit | null = null;
  const residualOf = (f: DirectionFit, s: DirSample): number => {
    const ux = Math.cos(f.angle);
    const uy = Math.sin(f.angle);
    return Math.abs(-uy * (s.x - anchor.x) + ux * (s.y - anchor.y));
  };
  const along = (f: DirectionFit, s: DirSample): number =>
    Math.cos(f.angle) * (s.x - anchor.x) + Math.sin(f.angle) * (s.y - anchor.y);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] as DirSample;
    if (fit !== null && fit.span >= minSpan) {
      const thr = Math.max(minRes, k * fit.rms);
      const res = residualOf(fit, s);
      const next = samples[i + 1];
      const bad = res > thr;
      const confirmed = next === undefined || residualOf(fit, next) > thr;
      if (bad) {
        if (confirmed) return i;
        continue; // a one-frame outlier: keep it out of the running fit
      }
      // A rebound: the ball comes back along the line by more than the noise.
      if (along(fit, s) < fit.span - Math.max(minRes, 3 * fit.rms)) return i;
    }
    fit = anchoredDirection(anchor, samples.slice(0, i + 1));
  }
  return samples.length;
}
