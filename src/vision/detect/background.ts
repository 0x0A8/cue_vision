/**
 * Cloth background model (SPEC §6.5.2). The cloth colour is the mode of the chromaticity
 * histogram over the detection mask (the cloth dominates even with 16 balls on). The per-pixel
 * background B is a large-kernel median of cloth-classified pixels at 1/4 resolution (it
 * captures the lighting gradient), upsampled to the detection scale. Later rest snapshots
 * refine it per pixel by EMA, using only pixels classified as cloth.
 *
 * We work in chromaticity (R, G, B)/(R+G+B) of the 8-bit frame plus a brightness ratio rather
 * than Lab: gamma encoding scales all three channels alike, so chromaticity is invariant to
 * shading and shadows, which is what the shadow rule needs.
 */
import type { CvModule } from '../cv/types.ts';
import type { DetectGeometry } from './geometry.ts';

export interface BackgroundModel {
  /** RGB per pixel (8-bit scale), detection resolution. */
  readonly rgb: Float32Array;
  /** Cloth chromaticity (r, g) mode. */
  readonly clothR: number;
  readonly clothG: number;
  /** Snapshots folded in so far. */
  updates: number;
  /** Mean cloth brightness (R+G+B) at the last update, to detect lighting changes. */
  meanS: number;
}

const DOWN = 4;
const HIST = 64;

/** Chromaticity mode over the mask (sampled every other pixel). */
function clothMode(rgba: Uint8Array, geo: DetectGeometry): { r: number; g: number } {
  const hist = new Uint32Array(HIST * HIST);
  const { width: W, mask } = geo;
  for (let v = geo.v0; v < geo.v1; v += 2) {
    for (let u = geo.u0; u < geo.u1; u += 2) {
      const i = v * W + u;
      if (!mask[i]) continue;
      const R = rgba[i * 4] as number;
      const G = rgba[i * 4 + 1] as number;
      const B = rgba[i * 4 + 2] as number;
      const S = R + G + B;
      if (S < 30) continue;
      const br = Math.min(HIST - 1, Math.floor((R / S) * HIST));
      const bg = Math.min(HIST - 1, Math.floor((G / S) * HIST));
      hist[bg * HIST + br] = (hist[bg * HIST + br] as number) + 1;
    }
  }
  // Mode of the 3×3-smoothed histogram.
  let best = -1;
  let bi = 0;
  let bj = 0;
  for (let j = 1; j < HIST - 1; j++) {
    for (let i = 1; i < HIST - 1; i++) {
      let s = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s += hist[(j + dj) * HIST + i + di] as number;
      if (s > best) {
        best = s;
        bi = i;
        bj = j;
      }
    }
  }
  // Refine: mean chromaticity of pixels in the mode neighbourhood.
  let sr = 0;
  let sg = 0;
  let n = 0;
  const lo = (bi - 1.5) / HIST;
  const hi = (bi + 2.5) / HIST;
  const lo2 = (bj - 1.5) / HIST;
  const hi2 = (bj + 2.5) / HIST;
  for (let v = geo.v0; v < geo.v1; v += 2) {
    for (let u = geo.u0; u < geo.u1; u += 2) {
      const i = v * W + u;
      if (!mask[i]) continue;
      const R = rgba[i * 4] as number;
      const G = rgba[i * 4 + 1] as number;
      const S = R + G + (rgba[i * 4 + 2] as number);
      if (S < 30) continue;
      const r = R / S;
      const g = G / S;
      if (r >= lo && r < hi && g >= lo2 && g < hi2) {
        sr += r;
        sg += g;
        n++;
      }
    }
  }
  return n > 0 ? { r: sr / n, g: sg / n } : { r: (bi + 0.5) / HIST, g: (bj + 0.5) / HIST };
}

/** Build the background model from one rectified RGBA frame. */
export function initBackground(cv: CvModule, rgba: Uint8Array, geo: DetectGeometry): BackgroundModel {
  const { width: W, height: H, mask } = geo;
  const mode = clothMode(rgba, geo);
  // Cloth classification: chromaticity distance below an adaptive threshold.
  const dist = new Float32Array(W * H);
  const sample: number[] = [];
  for (let v = geo.v0; v < geo.v1; v++) {
    for (let u = geo.u0; u < geo.u1; u++) {
      const i = v * W + u;
      if (!mask[i]) continue;
      const R = rgba[i * 4] as number;
      const G = rgba[i * 4 + 1] as number;
      const S = R + G + (rgba[i * 4 + 2] as number);
      const d = S < 15 ? 1 : Math.hypot(R / S - mode.r, G / S - mode.g);
      dist[i] = d;
      if ((u + v) % 5 === 0) sample.push(d);
    }
  }
  sample.sort((p, q) => p - q);
  const med = sample[Math.floor(sample.length / 2)] ?? 0.01;
  const tau = 3 * (med / 1.18) + 0.008;
  const Wl = Math.max(4, Math.round(W / DOWN));
  const Hl = Math.max(4, Math.round(H / DOWN));
  const premul = new cv.Mat(H, W, cv.CV_8UC4, new cv.Scalar(0, 0, 0, 0));
  const lowP = new cv.Mat();
  const fill = new cv.Mat();
  const low8 = new cv.Mat(Hl, Wl, cv.CV_8UC3, new cv.Scalar(0, 0, 0));
  const med8 = new cv.Mat();
  const up = new cv.Mat();
  let clothSum = 0;
  let clothN = 0;
  try {
    // RGB of cloth pixels, alpha = cloth flag; area-downsampled, then normalised by alpha.
    const pd = premul.data;
    for (let v = geo.v0; v < geo.v1; v++) {
      for (let u = geo.u0; u < geo.u1; u++) {
        const i = v * W + u;
        if (!mask[i] || (dist[i] as number) > tau) continue;
        const o = i * 4;
        pd[o] = rgba[o] as number;
        pd[o + 1] = rgba[o + 1] as number;
        pd[o + 2] = rgba[o + 2] as number;
        pd[o + 3] = 255;
        clothSum += (rgba[o] as number) + (rgba[o + 1] as number) + (rgba[o + 2] as number);
        clothN++;
      }
    }
    cv.resize(premul, lowP, new cv.Size(Wl, Hl), 0, 0, cv.INTER_AREA);
    // Wide normalised box filter fills low-res cells with little cloth (ball clusters, hands).
    const lowF = new cv.Mat();
    try {
      lowP.convertTo(lowF, cv.CV_32F);
      const k = Math.max(3, 2 * Math.round(Wl / 16) + 1);
      cv.boxFilter(lowF, fill, -1, new cv.Size(k, k), new cv.Point(-1, -1), true, cv.BORDER_REPLICATE);
    } finally {
      lowF.delete();
    }
    const lp = lowP.data;
    const fp = fill.data32F;
    const ld = low8.data;
    const meanR = clothN > 0 ? clothSum / clothN / 3 : 100;
    for (let i = 0; i < Wl * Hl; i++) {
      const a = lp[i * 4 + 3] as number;
      let r: number;
      let gg: number;
      let b: number;
      if (a >= 128) {
        r = ((lp[i * 4] as number) * 255) / a;
        gg = ((lp[i * 4 + 1] as number) * 255) / a;
        b = ((lp[i * 4 + 2] as number) * 255) / a;
      } else {
        const fa = fp[i * 4 + 3] as number;
        if (fa > 1) {
          r = ((fp[i * 4] as number) * 255) / fa;
          gg = ((fp[i * 4 + 1] as number) * 255) / fa;
          b = ((fp[i * 4 + 2] as number) * 255) / fa;
        } else {
          r = mode.r * 3 * meanR;
          gg = mode.g * 3 * meanR;
          b = (1 - mode.r - mode.g) * 3 * meanR;
        }
      }
      ld[i * 3] = Math.min(255, Math.round(r));
      ld[i * 3 + 1] = Math.min(255, Math.round(gg));
      ld[i * 3 + 2] = Math.min(255, Math.round(b));
    }
    // Median over ~90 mm removes remaining non-cloth specks (balls classified as cloth).
    cv.medianBlur(low8, med8, 11);
    cv.resize(med8, up, new cv.Size(W, H), 0, 0, cv.INTER_LINEAR);
    const ud = up.data;
    const rgb = new Float32Array(W * H * 3);
    for (let i = 0; i < W * H * 3; i++) rgb[i] = ud[i] as number;
    return { rgb, clothR: mode.r, clothG: mode.g, updates: 1, meanS: clothN > 0 ? clothSum / clothN : 0 };
  } finally {
    premul.delete();
    lowP.delete();
    fill.delete();
    low8.delete();
    med8.delete();
    up.delete();
  }
}

/**
 * EMA update with this snapshot's cloth pixels: `cloth[i]` = 1 where the pixel was classified
 * as cloth and is clear of detections and occluders.
 */
export function updateBackground(
  bg: BackgroundModel,
  rgba: Uint8Array,
  cloth: Uint8Array,
  geo: DetectGeometry,
  beta = 0.3,
): void {
  const W = geo.width;
  const B = bg.rgb;
  let sum = 0;
  let n = 0;
  for (let v = geo.v0; v < geo.v1; v++) {
    for (let u = geo.u0; u < geo.u1; u++) {
      const i = v * W + u;
      if (!cloth[i]) continue;
      const o = i * 3;
      const q = i * 4;
      const r = rgba[q] as number;
      const g = rgba[q + 1] as number;
      const b = rgba[q + 2] as number;
      B[o] = (B[o] as number) + beta * (r - (B[o] as number));
      B[o + 1] = (B[o + 1] as number) + beta * (g - (B[o + 1] as number));
      B[o + 2] = (B[o + 2] as number) + beta * (b - (B[o + 2] as number));
      sum += r + g + b;
      n++;
    }
  }
  bg.updates++;
  if (n > 0) bg.meanS = sum / n;
}

/** Mean brightness of mask pixels whose chromaticity is cloth-like (lighting change check). */
export function clothBrightness(rgba: Uint8Array, bg: BackgroundModel, geo: DetectGeometry): number {
  const W = geo.width;
  let sum = 0;
  let n = 0;
  for (let v = geo.v0; v < geo.v1; v += 3) {
    for (let u = geo.u0; u < geo.u1; u += 3) {
      const i = v * W + u;
      if (!geo.mask[i]) continue;
      const R = rgba[i * 4] as number;
      const G = rgba[i * 4 + 1] as number;
      const S = R + G + (rgba[i * 4 + 2] as number);
      if (S < 15) continue;
      if (Math.hypot(R / S - bg.clothR, G / S - bg.clothG) > 0.04) continue;
      sum += S;
      n++;
    }
  }
  return n > 0 ? sum / n : 0;
}

