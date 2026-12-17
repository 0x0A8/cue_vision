/**
 * Aim sigma auto-update (docs/SPEC.md §11, Phase 6).
 * Object-ball direction errors are converted to cue aim errors Δ = δθ_ob · 2R · cos φ / D_c
 * (the inverse of §7.2), the per-player bias is removed, and the variance is estimated with a
 * conjugate inverse-gamma prior centred on the current sigma (prior weight 15 shots) over a
 * rolling window of the last 100 shots, excluding |Δ − bias| > 4σ.
 */
import type { PlayerId, ShotFacts } from '../records.ts';
import { BALL_RADIUS_MM } from '../table/presets.ts';

export interface AimErrorSample {
  /** Signed object-ball direction error, degrees. */
  readonly objectErrorDeg: number;
  readonly cutAngleRad: number;
  /** Cue ball travel to contact, mm. */
  readonly cueDistance: number;
}

export interface SigmaOptions {
  /** Prior weight in shots. Default 15. */
  readonly priorWeight?: number;
  /** Rolling window in shots. Default 100. */
  readonly window?: number;
  /** Outlier cut in current sigmas. Default 4. */
  readonly outlierSigmas?: number;
  /** Default: regulation ball radius. */
  readonly ballRadius?: number;
}

export interface SigmaEstimate {
  readonly sigmaDeg: number;
  /** Samples used after windowing and outlier exclusion. */
  readonly n: number;
  /** Mean cue aim error of the samples used, degrees. */
  readonly biasDeg: number;
}

export const SIGMA_PRIOR_WEIGHT = 15;
export const SIGMA_WINDOW = 100;
export const SIGMA_OUTLIER_SIGMAS = 4;

/** Cue aim error in degrees, or null when the geometry cannot be inverted. */
export function cueAimErrorDeg(
  sample: AimErrorSample,
  ballRadius: number = BALL_RADIUS_MM,
): number | null {
  const cos = Math.cos(sample.cutAngleRad);
  if (!(cos > 0) || !(sample.cueDistance > 0)) return null;
  return (sample.objectErrorDeg * 2 * ballRadius * cos) / sample.cueDistance;
}

/** The player's measured shots, in time order, as sigma samples. */
export function aimSamplesFromShots(
  shots: readonly ShotFacts[],
  playerId: PlayerId,
): AimErrorSample[] {
  const out: { t: number; sample: AimErrorSample }[] = [];
  for (const s of shots) {
    if (s.shooterId !== playerId || s.aim === null) continue;
    out.push({
      t: s.timestamp,
      sample: {
        objectErrorDeg: s.aim.aimErrorDeg,
        cutAngleRad: s.aim.cutAngleRad,
        cueDistance: s.aim.cueDistance,
      },
    });
  }
  return out.sort((a, b) => a.t - b.t).map((o) => o.sample);
}

function mean(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/**
 * New sigma from chronological samples. The point estimate is
 * σ² = (ν₀σ₀² + Σ(Δ − bias)²) / (ν₀ + n − 1): the inverse-gamma posterior scale over shape
 * with prior IG(ν₀/2, ν₀σ₀²/2), one degree of freedom spent on the bias.
 */
export function estimateSigma(
  samples: readonly AimErrorSample[],
  currentSigmaDeg: number,
  options: SigmaOptions = {},
): SigmaEstimate {
  if (!(currentSigmaDeg > 0)) throw new Error('current sigma must be positive');
  const prior = options.priorWeight ?? SIGMA_PRIOR_WEIGHT;
  const window = options.window ?? SIGMA_WINDOW;
  const cut = (options.outlierSigmas ?? SIGMA_OUTLIER_SIGMAS) * currentSigmaDeg;
  const radius = options.ballRadius ?? BALL_RADIUS_MM;
  const deltas: number[] = [];
  for (const s of samples.slice(-window)) {
    const d = cueAimErrorDeg(s, radius);
    if (d !== null) deltas.push(d);
  }
  if (deltas.length === 0) return { sigmaDeg: currentSigmaDeg, n: 0, biasDeg: 0 };
  const rough = mean(deltas);
  const kept = deltas.filter((d) => Math.abs(d - rough) <= cut);
  if (kept.length === 0) return { sigmaDeg: currentSigmaDeg, n: 0, biasDeg: 0 };
  const bias = mean(kept);
  const ss = kept.reduce((acc, d) => acc + (d - bias) ** 2, 0);
  const dof = prior + kept.length - 1;
  if (dof <= 0) return { sigmaDeg: currentSigmaDeg, n: kept.length, biasDeg: bias };
  const variance = (prior * currentSigmaDeg ** 2 + ss) / dof;
  return { sigmaDeg: Math.sqrt(variance), n: kept.length, biasDeg: bias };
}
