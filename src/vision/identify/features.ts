/**
 * Ball appearance features (SPEC §6.6). Pure TS.
 *
 * The "zoom patch" is sampled straight from the camera frame on a fixed grid over the ball's
 * apparent disc (a sphere images as a disc; resampling the camera pixels is equivalent to a
 * 1.5 px/mm rectified patch and much cheaper). Colours are linearised and normalised twice:
 * by the local illumination (the cloth background brightness at the ball, so lamp falloff
 * cancels) and by the session white reference (white balance: the cue ball once identified,
 * else bright near-neutral ball pixels, i.e. stripe caps, number circles and the cue ball).
 */
import type { RgbaImage } from '../calib/types.ts';
import { SRGB_TO_LINEAR, linearToLab } from './colour.ts';

/** Grid samples across the ball diameter. */
export const PATCH_GRID = 22;

export interface BallSamples {
  /** Illumination-normalised linear RGB per sample (3 floats). */
  readonly rgb: Float32Array;
  /** Normalised radius ρ = distance / apparent radius, per sample. */
  readonly rho: Float32Array;
  /** 1 where the source pixel is near-saturated (specular candidate). */
  readonly sat: Uint8Array;
  readonly n: number;
}

function bilinear(img: RgbaImage, u: number, v: number, out: Float64Array): boolean {
  const u0 = Math.floor(u);
  const v0 = Math.floor(v);
  if (u0 < 0 || v0 < 0 || u0 + 1 >= img.width || v0 + 1 >= img.height) return false;
  const tu = u - u0;
  const tv = v - v0;
  const W = img.width;
  const d = img.data;
  const i00 = (v0 * W + u0) * 4;
  const i01 = i00 + 4;
  const i10 = i00 + W * 4;
  const i11 = i10 + 4;
  let mx = 0;
  for (let c = 0; c < 3; c++) {
    const a = d[i00 + c] as number;
    const b = d[i01 + c] as number;
    const e = d[i10 + c] as number;
    const f = d[i11 + c] as number;
    mx = Math.max(mx, a, b, e, f);
    // Interpolate in linear light.
    out[c] =
      (1 - tv) * ((1 - tu) * (SRGB_TO_LINEAR[a] as number) + tu * (SRGB_TO_LINEAR[b] as number)) +
      tv * ((1 - tu) * (SRGB_TO_LINEAR[e] as number) + tu * (SRGB_TO_LINEAR[f] as number));
  }
  out[3] = mx;
  return true;
}

/**
 * Sample a ball's apparent disc (centre (u, v), radius r px) up to ρ = 0.95. `illum` is the
 * local illumination (linear luminance of the cloth background at the ball).
 */
export function sampleBall(img: RgbaImage, u: number, v: number, r: number, illum: number): BallSamples {
  const N = PATCH_GRID;
  const rgb = new Float32Array(N * N * 3);
  const rho = new Float32Array(N * N);
  const sat = new Uint8Array(N * N);
  const tmp = new Float64Array(4);
  const inv = 1 / Math.max(1e-4, illum);
  let n = 0;
  for (let j = 0; j < N; j++) {
    const y = ((j + 0.5) / N) * 2 - 1;
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N) * 2 - 1;
      const p = Math.hypot(x, y);
      if (p > 0.95) continue;
      if (!bilinear(img, u + x * r, v + y * r, tmp)) continue;
      rgb[n * 3] = (tmp[0] as number) * inv;
      rgb[n * 3 + 1] = (tmp[1] as number) * inv;
      rgb[n * 3 + 2] = (tmp[2] as number) * inv;
      rho[n] = p;
      sat[n] = (tmp[3] as number) >= 250 ? 1 : 0;
      n++;
    }
  }
  return { rgb, rho, sat, n };
}

/** White reference: per-channel illumination-normalised linear RGB of white ball material. */
export type WhiteRef = readonly [number, number, number];

/**
 * Estimate the white reference from bright near-neutral samples pooled over balls (inner
 * disc only, not saturated). Returns null when there is too little evidence.
 */
export function estimateWhite(balls: readonly BallSamples[]): WhiteRef | null {
  const cand: { y: number; r: number; g: number; b: number }[] = [];
  for (const s of balls) {
    for (let k = 0; k < s.n; k++) {
      if ((s.rho[k] as number) > 0.8 || s.sat[k]) continue;
      const r = s.rgb[k * 3] as number;
      const g = s.rgb[k * 3 + 1] as number;
      const b = s.rgb[k * 3 + 2] as number;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mn <= 0 || mx / mn > 1.6) continue;
      cand.push({ y: 0.2126 * r + 0.7152 * g + 0.0722 * b, r, g, b });
    }
  }
  if (cand.length < 12) return null;
  cand.sort((p, q) => q.y - p.y);
  // Brightest neutral samples: white material on the lit side (dark neutrals are black/rims).
  const top = cand.slice(0, Math.max(8, Math.floor(cand.length * 0.15)));
  const med = (f: (c: (typeof top)[number]) => number): number => {
    const v = top.map(f).sort((p, q) => p - q);
    return v[Math.floor(v.length / 2)] as number;
  };
  return [med((c) => c.r), med((c) => c.g), med((c) => c.b)];
}

/** White reference from one ball known to be the cue ball (inner disc median). */
export function whiteFromCue(s: BallSamples): WhiteRef | null {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  for (let k = 0; k < s.n; k++) {
    if ((s.rho[k] as number) > 0.6 || s.sat[k]) continue;
    r.push(s.rgb[k * 3] as number);
    g.push(s.rgb[k * 3 + 1] as number);
    b.push(s.rgb[k * 3 + 2] as number);
  }
  if (r.length < 8) return null;
  const q = (a: number[]): number => a.sort((x, y) => x - y)[Math.floor(a.length * 0.6)] as number;
  return [q(r), q(g), q(b)];
}

export interface BallFeatures {
  /** Inner disc (ρ ≤ 0.8) class fractions. */
  readonly fWhite: number;
  readonly fBlack: number;
  readonly fColored: number;
  /** Coloured / white fraction in the annulus 0.55 ≤ ρ ≤ 0.95. */
  readonly fColoredAnnulus: number;
  readonly fWhiteAnnulus: number;
  /** Chroma-weighted mean hue of coloured samples, radians (a*, b* plane). */
  readonly hue: number;
  /** Mean resultant length of the hue (0..1, concentration). */
  readonly hueR: number;
  /** Mean chroma of coloured samples. */
  readonly chroma: number;
  /** 75th percentile L* of coloured samples. */
  readonly lightness: number;
  /** Coloured samples used for the colour statistics. */
  readonly nColored: number;
  readonly n: number;
}

/** Pixel-class thresholds on white-balanced L*a*b*. */
export interface ClassThresholds {
  /** Below: black (if also low chroma). */
  readonly blackL: number;
  readonly blackC: number;
  /** Chroma below: white (achromatic, not black). Scales down with L* for shaded pixels. */
  readonly whiteC: number;
}

export const DEFAULT_THRESHOLDS: ClassThresholds = { blackL: 22, blackC: 14, whiteC: 16 };

export function computeFeatures(s: BallSamples, white: WhiteRef, th: ClassThresholds = DEFAULT_THRESHOLDS): BallFeatures {
  const n = s.n;
  const cls = new Uint8Array(n); // 0 white, 1 black, 2 coloured, 3 specular (dropped)
  const Ls = new Float32Array(n);
  const As = new Float32Array(n);
  const Bs = new Float32Array(n);
  let nSat = 0;
  let nInner = 0;
  for (let k = 0; k < n; k++) {
    if ((s.rho[k] as number) <= 0.8) {
      nInner++;
      if (s.sat[k]) nSat++;
    }
  }
  // Specular removal: a small near-saturated area is a highlight, not ball material.
  const dropSat = nSat > 0 && nSat < 0.04 * Math.max(1, nInner);
  for (let k = 0; k < n; k++) {
    const lab = linearToLab(
      (s.rgb[k * 3] as number) / white[0],
      (s.rgb[k * 3 + 1] as number) / white[1],
      (s.rgb[k * 3 + 2] as number) / white[2],
    );
    Ls[k] = lab.L;
    As[k] = lab.a;
    Bs[k] = lab.b;
    if (dropSat && s.sat[k]) {
      cls[k] = 3;
      continue;
    }
    const C = Math.hypot(lab.a, lab.b);
    // Achromatic threshold relaxes for shaded (dark) pixels, whose chroma shrinks too.
    const wc = th.whiteC * Math.min(1, Math.max(0.5, lab.L / 60));
    if (lab.L < th.blackL && C < th.blackC) cls[k] = 1;
    else if (C < wc) cls[k] = 0;
    else cls[k] = 2;
  }
  let iw = 0;
  let ik = 0;
  let ic = 0;
  let aw = 0;
  let ac = 0;
  let at = 0;
  let sa = 0;
  let sb = 0;
  let sc = 0;
  const Lc: number[] = [];
  for (let k = 0; k < n; k++) {
    const c = cls[k] as number;
    if (c === 3) continue;
    const p = s.rho[k] as number;
    if (p <= 0.8) {
      if (c === 0) iw++;
      else if (c === 1) ik++;
      else ic++;
    }
    if (p >= 0.55) {
      at++;
      if (c === 2) ac++;
      else if (c === 0) aw++;
    }
    if (c === 2) {
      const a = As[k] as number;
      const b = Bs[k] as number;
      sa += a;
      sb += b;
      sc += Math.hypot(a, b);
      Lc.push(Ls[k] as number);
    }
  }
  const inner = Math.max(1, iw + ik + ic);
  Lc.sort((x, y) => x - y);
  const nC = Lc.length;
  return {
    fWhite: iw / inner,
    fBlack: ik / inner,
    fColored: ic / inner,
    fColoredAnnulus: at > 0 ? ac / at : 0,
    fWhiteAnnulus: at > 0 ? aw / at : 0,
    hue: Math.atan2(sb, sa),
    hueR: sc > 0 ? Math.hypot(sa, sb) / sc : 0,
    chroma: nC > 0 ? sc / nC : 0,
    lightness: nC > 0 ? (Lc[Math.min(nC - 1, Math.floor(nC * 0.75))] as number) : 0,
    nColored: nC,
    n,
  };
}
