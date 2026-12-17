/**
 * Foreground score with the shadow rule (SPEC §6.5.3), then morphology.
 *
 *   F = e / σ_c + max(0, |ln ρ| − τ) / σ_L
 *
 * e: chromaticity distance to the background, scaled by the background brightness (≈ 8-bit
 * units, so the noise level is roughly uniform); ρ: brightness ratio to the background.
 * Shadow rule: ρ ∈ [0.45, 0.95] with a chromaticity shift below 1.5 σ_c is cloth in shadow.
 * σ_c and σ_L are re-estimated on every snapshot from the (cloth-dominated) mask pixels.
 */
import type { CvMat, CvModule } from '../cv/types.ts';
import type { BackgroundModel } from './background.ts';
import type { DetectGeometry } from './geometry.ts';

export interface ForegroundResult {
  /** Score per pixel (0 outside the mask). */
  readonly score: Float32Array;
  /** Binary foreground after open(3) + close(5), 255/0, CV_8UC1. Caller deletes. */
  readonly bin: CvMat;
  readonly sigmaC: number;
  readonly sigmaL: number;
}

export const FG_THRESHOLD = 4;

/** Noise scales from a sparse sample of mask pixels (medians are robust to the balls). */
function estimateNoise(rgba: Uint8Array, bg: BackgroundModel, geo: DetectGeometry): { sc: number; sl: number } {
  const W = geo.width;
  const B = bg.rgb;
  const es: number[] = [];
  const ls: number[] = [];
  for (let v = geo.v0; v < geo.v1; v += 3) {
    for (let u = geo.u0 + (v % 2); u < geo.u1; u += 3) {
      const i = v * W + u;
      if (!geo.mask[i]) continue;
      const q = i * 4;
      const o = i * 3;
      const R = rgba[q] as number;
      const G = rgba[q + 1] as number;
      const Bl = rgba[q + 2] as number;
      const S = R + G + Bl;
      const RB = B[o] as number;
      const GB = B[o + 1] as number;
      const BB = B[o + 2] as number;
      const SB = RB + GB + BB;
      if (S < 15 || SB < 15) continue;
      const dr = R / S - RB / SB;
      const dg = G / S - GB / SB;
      const db = Bl / S - BB / SB;
      es.push((Math.sqrt(dr * dr + dg * dg + db * db) * SB) / 3);
      ls.push(Math.log(S / SB));
    }
  }
  if (es.length < 10) return { sc: 2, sl: 0.03 };
  es.sort((a, b) => a - b);
  const sc = (es[Math.floor(es.length / 2)] as number) / 1.18;
  ls.sort((a, b) => a - b);
  const ml = ls[Math.floor(ls.length / 2)] as number;
  const dev = ls.map((x) => Math.abs(x - ml)).sort((a, b) => a - b);
  const sl = 1.4826 * (dev[Math.floor(dev.length / 2)] as number);
  return { sc: Math.max(0.6, sc), sl: Math.max(0.01, sl) };
}

export function computeForeground(
  cv: CvModule,
  rgba: Uint8Array,
  bg: BackgroundModel,
  geo: DetectGeometry,
  scoreBuf?: Float32Array,
): ForegroundResult {
  const { width: W, height: H, mask } = geo;
  const { sc, sl } = estimateNoise(rgba, bg, geo);
  const tau = Math.max(0.06, 2.5 * sl);
  const score = scoreBuf && scoreBuf.length === W * H ? scoreBuf : new Float32Array(W * H);
  score.fill(0);
  const raw = new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0));
  const B = bg.rgb;
  const rd = raw.data;
  const invSc = 1 / sc;
  const invSl = 1 / sl;
  const shadowE = 1.5 * sc;
  for (let v = geo.v0; v < geo.v1; v++) {
    for (let u = geo.u0; u < geo.u1; u++) {
      const i = v * W + u;
      if (!mask[i]) continue;
      const q = i * 4;
      const o = i * 3;
      const R = rgba[q] as number;
      const G = rgba[q + 1] as number;
      const Bl = rgba[q + 2] as number;
      const S = R + G + Bl + 0.5;
      const RB = B[o] as number;
      const GB = B[o + 1] as number;
      const BB = B[o + 2] as number;
      const SB = RB + GB + BB + 0.5;
      // Chromaticity is meaningless in near-black pixels: weight it by brightness.
      const w = S < 24 ? S / 24 : 1;
      const dr = R / S - RB / SB;
      const dg = G / S - GB / SB;
      const db = Bl / S - BB / SB;
      // Scaled by the pixel's own brightness: chromaticity noise grows as 1/S, so dark pixels
      // (shaded ball undersides, cast shadows) do not turn into speckle.
      const e = (w * Math.sqrt(dr * dr + dg * dg + db * db) * Math.min(S, SB)) / 3;
      const rho = S / SB;
      let f: number;
      if (rho >= 0.45 && rho <= 0.95 && e < shadowE) f = 0;
      else f = e * invSc + Math.max(0, Math.abs(Math.log(rho)) - tau) * invSl;
      score[i] = f;
      if (f > FG_THRESHOLD) rd[i] = 255;
    }
  }
  const bin = new cv.Mat();
  const k3 = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3));
  const k5 = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5));
  const tmp = new cv.Mat();
  try {
    cv.morphologyEx(raw, tmp, cv.MORPH_OPEN, k3);
    cv.morphologyEx(tmp, bin, cv.MORPH_CLOSE, k5);
    // Closing can leak outside the mask.
    cv.bitwise_and(bin, geo.maskMat, bin);
  } catch (err) {
    bin.delete();
    throw err;
  } finally {
    raw.delete();
    tmp.delete();
    k3.delete();
    k5.delete();
  }
  return { score, bin, sigmaC: sc, sigmaL: sl };
}
