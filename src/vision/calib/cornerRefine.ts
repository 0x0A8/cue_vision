/**
 * Marker corner refinement by edge-line fitting (replaces cornerSubPix-style refinement,
 * which biases convex corners inwards by 0.2-0.4 px on small, slightly blurred markers).
 *
 * For each side of the black square, sub-pixel edge points are found along the side normal
 * where the (linearised) intensity crosses halfway between the local black and white levels;
 * a line is fitted to them (total least squares, one outlier pass) and adjacent lines are
 * intersected. Straight-edge fits are unbiased under symmetric blur, and the sRGB-like gamma
 * is undone first so the halfway level is a true 50 % coverage level.
 */
import type { Pixel } from '../rectify/cameraModel.ts';
import type { MarkerDetection } from './types.ts';

/** 8-bit single-channel image. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

const LINEAR = (() => {
  const t = new Float64Array(256);
  for (let i = 0; i < 256; i++) t[i] = (i / 255) ** 2.2;
  return t;
})();

function sample(img: GrayImage, x: number, y: number): number {
  const w = img.width;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= img.height - 1) return Number.NaN;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  const d = img.data;
  const a = LINEAR[d[i] as number] as number;
  const b = LINEAR[d[i + 1] as number] as number;
  const c = LINEAR[d[i + w] as number] as number;
  const e = LINEAR[d[i + w + 1] as number] as number;
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
}

interface Line {
  /** Unit normal and offset: n·p = c. */
  readonly nx: number;
  readonly ny: number;
  readonly c: number;
}

function fitLine(pts: readonly { x: number; y: number }[]): Line | null {
  if (pts.length < 3) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  // Normal = eigenvector of the smaller eigenvalue of the scatter matrix.
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const nx = -Math.sin(th);
  const ny = Math.cos(th);
  return { nx, ny, c: nx * mx + ny * my };
}

function intersect(a: Line, b: Line): Pixel | null {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-9) return null;
  return { u: (a.c * b.ny - a.ny * b.c) / det, v: (a.nx * b.c - a.c * b.nx) / det };
}

/**
 * Refine one marker's corners. Returns the input unchanged when the edges cannot be measured
 * reliably (too small, at the image border, low contrast).
 *
 * Two passes: the second is centred on the first pass's edges. Small markers whose detected
 * corners sit more than the profile reach off the true edge get a first pass with a wider reach.
 */
export function refineMarkerCorners(img: GrayImage, det: MarkerDetection): MarkerDetection {
  const first = refineOnce(img, det, 1.0) ?? refineOnce(img, det, 2.2) ?? refineOnce(img, det, 3.0);
  if (!first) return det;
  return refineOnce(img, first, 1.0) ?? first;
}

function refineOnce(img: GrayImage, det: MarkerDetection, minReach: number): MarkerDetection | null {
  const cs = det.corners;
  const cx = (cs[0].u + cs[1].u + cs[2].u + cs[3].u) / 4;
  const cy = (cs[0].v + cs[1].v + cs[2].v + cs[3].v) / 4;
  const lines: Line[] = [];
  for (let s = 0; s < 4; s++) {
    const a = cs[s] as Pixel;
    const b = cs[(s + 1) % 4] as Pixel;
    const len = Math.hypot(b.u - a.u, b.v - a.v);
    if (len < 6) return null;
    const tx = (b.u - a.u) / len;
    const ty = (b.v - a.v) / len;
    // Outward normal (away from the marker centre).
    let nx = -ty;
    let ny = tx;
    const mxs = (a.u + b.u) / 2;
    const mys = (a.v + b.v) / 2;
    if ((mxs - cx) * nx + (mys - cy) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    // Border thickness across this side: 1/6 of the distance to the opposite side.
    const o1 = cs[(s + 2) % 4] as Pixel;
    const o2 = cs[(s + 3) % 4] as Pixel;
    const across = Math.abs(((o1.u + o2.u) / 2 - mxs) * nx + ((o1.v + o2.v) / 2 - mys) * ny);
    // Symmetric reach of 3/4 cell: the black border is one cell thick and the white quiet zone
    // 0.82 cell wide before the card edge.
    const cellAcross = across / 6;
    const inR = Math.max(minReach, Math.min(3.5, 0.75 * cellAcross));
    const outR = inR;
    const pts: { x: number; y: number }[] = [];
    const nSamples = Math.max(6, Math.round(len / 1.2));
    for (let k = 0; k < nSamples; k++) {
      const f = 0.15 + (0.7 * (k + 0.5)) / nSamples;
      const px = a.u + (b.u - a.u) * f;
      const py = a.v + (b.v - a.v) * f;
      // Profile from inside (black) to outside (white).
      const steps = Math.round((inR + outR) / 0.1);
      const prof = new Float64Array(steps + 1);
      let bad = false;
      for (let i = 0; i <= steps; i++) {
        const o = -inR + i * 0.1;
        const v = sample(img, px + nx * o, py + ny * o);
        if (Number.isNaN(v)) {
          bad = true;
          break;
        }
        prof[i] = v;
      }
      if (bad) continue;
      const nEnd = Math.max(2, Math.round(steps * 0.15));
      let lo = 0;
      let hi = 0;
      for (let i = 0; i < nEnd; i++) {
        lo += prof[i] as number;
        hi += prof[steps - i] as number;
      }
      lo /= nEnd;
      hi /= nEnd;
      if (hi - lo < 0.04) continue;
      const mid = (lo + hi) / 2;
      // Crossing nearest the profile centre.
      let best = Number.NaN;
      let bestDist = Infinity;
      for (let i = 0; i < steps; i++) {
        const p0 = prof[i] as number;
        const p1 = prof[i + 1] as number;
        if ((p0 - mid) * (p1 - mid) <= 0 && p0 !== p1) {
          const o = -inR + (i + (mid - p0) / (p1 - p0)) * 0.1;
          if (Math.abs(o) < bestDist) {
            bestDist = Math.abs(o);
            best = o;
          }
        }
      }
      if (Number.isNaN(best)) continue;
      pts.push({ x: px + nx * best, y: py + ny * best });
    }
    let line = fitLine(pts);
    if (!line) return null;
    // One outlier-rejection pass.
    const l0 = line;
    const resid = pts.map((p) => Math.abs(l0.nx * p.x + l0.ny * p.y - l0.c));
    const sorted = resid.slice().sort((x, y) => x - y);
    const thr = Math.max(0.15, 3 * (sorted[sorted.length >> 1] ?? 0));
    const kept = pts.filter((_, i) => (resid[i] ?? 0) <= thr);
    line = fitLine(kept) ?? line;
    if (kept.length < Math.max(4, nSamples * 0.4)) return null;
    lines.push(line);
  }
  const out: Pixel[] = [];
  for (let k = 0; k < 4; k++) {
    // Corner k lies between side k-1 (corner k-1 → k) and side k (corner k → k+1).
    const p = intersect(lines[(k + 3) % 4] as Line, lines[k] as Line);
    const orig = cs[k] as Pixel;
    if (!p || Math.hypot(p.u - orig.u, p.v - orig.v) > 3.5) return null;
    out.push(p);
  }
  return { id: det.id, corners: [out[0] as Pixel, out[1] as Pixel, out[2] as Pixel, out[3] as Pixel] };
}
