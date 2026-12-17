/**
 * Identification likelihood (SPEC §6.6):
 *   log P(features | id) = log P(pattern | type(id)) + w · log P(colour | group(id))
 * Pattern: independent Beta densities over the white, black and annulus-coloured fractions per
 * type (cue / solid / stripe / eight). Colour: von Mises over hue × Gaussians over L* and
 * chroma per colour group (maroon vs red mainly by L*, purple vs blue by hue). Parameters are
 * fitted on synthetic frames by tools/synth/fit-id-model.ts and committed as id-model.json.
 */
import { ballColorGroup, ballKind, type BallColorGroup, type BallId, type BallKind } from '../../engine/types.ts';
import type { BallFeatures, ClassThresholds } from './features.ts';
import fitted from './id-model.json' with { type: 'json' };

export type ColourGroup = Exclude<BallColorGroup, 'white' | 'black'>;
export const COLOUR_GROUPS: readonly ColourGroup[] = ['yellow', 'blue', 'red', 'purple', 'orange', 'green', 'maroon'];

export interface BetaParams {
  readonly a: number;
  readonly b: number;
}

export interface PatternModel {
  readonly fWhite: BetaParams;
  readonly fBlack: BetaParams;
  readonly fColoredAnnulus: BetaParams;
}

export interface ColourModel {
  /** Mean hue, radians. */
  readonly hue: number;
  readonly kappa: number;
  readonly lMean: number;
  readonly lSigma: number;
  readonly cMean: number;
  readonly cSigma: number;
}

export interface IdModel {
  readonly version: 1;
  readonly thresholds: ClassThresholds;
  readonly pattern: Readonly<Record<BallKind, PatternModel>>;
  readonly colour: Readonly<Record<ColourGroup, ColourModel>>;
  /** Colour log-likelihood used for the cue and eight ball (no colour group). */
  readonly neutralColourLogLik: number;
  /** Coloured samples needed for the colour term to count fully. */
  readonly colourMinSamples: number;
  /** Weight of the colour term. */
  readonly colourWeight: number;
  /** Assignment: cost of leaving a detection unknown (nats above its best ID). */
  readonly unknownCost: number;
  /** Confidence mapping 1 − exp(−Δc / κ). */
  readonly confidenceKappa: number;
  /** Distance term per 10 mm for IDs present in the previous rest state. */
  readonly lambdaDistance: number;
}

export const ID_MODEL: IdModel = fitted as IdModel;

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);

/** log Γ(x) (Lanczos, g = 7). */
export function logGamma(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const xx = x - 1;
  let a = c[0] as number;
  const t = xx + 7.5;
  for (let i = 1; i < 9; i++) a += (c[i] as number) / (xx + i);
  return LOG_SQRT_2PI + (xx + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Beta log-density with the argument clamped to [0.01, 0.99] (fractions hit 0 and 1). */
export function logBeta(x: number, p: BetaParams): number {
  const v = Math.min(0.99, Math.max(0.01, x));
  return (
    (p.a - 1) * Math.log(v) +
    (p.b - 1) * Math.log(1 - v) +
    logGamma(p.a + p.b) -
    logGamma(p.a) -
    logGamma(p.b)
  );
}

/** log I0(κ) (modified Bessel), series / asymptotic. */
function logI0(k: number): number {
  if (k < 15) {
    let sum = 1;
    let term = 1;
    for (let i = 1; i < 60; i++) {
      term *= (k * k) / (4 * i * i);
      sum += term;
      if (term < 1e-12 * sum) break;
    }
    return Math.log(sum);
  }
  return k - 0.5 * Math.log(2 * Math.PI * k);
}

function logGauss(x: number, mu: number, sigma: number): number {
  const z = (x - mu) / sigma;
  return -0.5 * z * z - Math.log(sigma) - LOG_SQRT_2PI;
}

export function patternLogLik(f: BallFeatures, m: PatternModel): number {
  return logBeta(f.fWhite, m.fWhite) + logBeta(f.fBlack, m.fBlack) + logBeta(f.fColoredAnnulus, m.fColoredAnnulus);
}

export function colourLogLik(f: BallFeatures, m: ColourModel): number {
  const vm = m.kappa * Math.cos(f.hue - m.hue) - logI0(m.kappa) - Math.log(2 * Math.PI);
  return vm + logGauss(f.lightness, m.lMean, m.lSigma) + logGauss(f.chroma, m.cMean, m.cSigma);
}

/** Log-likelihood of every ball id (index = id) for one detection. */
export function idLogLikelihoods(f: BallFeatures, model: IdModel = ID_MODEL): Float64Array {
  const out = new Float64Array(16);
  const pat: Partial<Record<BallKind, number>> = {};
  const col: Partial<Record<BallColorGroup, number>> = {};
  // Colour evidence counts in proportion to the coloured samples available.
  const w = model.colourWeight * Math.min(1, f.nColored / model.colourMinSamples);
  for (let id = 0 as BallId; id < 16; id = (id + 1) as BallId) {
    const kind = ballKind(id);
    const group = ballColorGroup(id);
    pat[kind] ??= patternLogLik(f, model.pattern[kind]);
    if (col[group] === undefined) {
      const cm = group === 'white' || group === 'black' ? null : model.colour[group];
      const raw = cm ? Math.max(-40, colourLogLik(f, cm)) : model.neutralColourLogLik;
      col[group] = w * raw + (model.colourWeight - w) * model.neutralColourLogLik;
    }
    out[id] = pat[kind] + col[group];
  }
  return out;
}
