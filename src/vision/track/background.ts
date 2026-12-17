/**
 * Pre-shot background for motion tracking (SPEC §6.8): the last rest frame with every ball
 * inpainted from the surrounding cloth. Each ball's silhouette ellipse (plus a margin for its
 * contact shadow) is filled with a per-channel plane fitted to a ring of cloth pixels around it,
 * which follows the local lighting gradient. Pure TS on low-res RGBA.
 */
import type { Vec2 } from '../../engine/types.ts';
import { tableToRect, type RectifiedGeometry } from '../rectify/lut.ts';
import { sampleSilhouette, type SilhouetteGrid } from '../rectify/silhouette.ts';

export interface InpaintRegion {
  /** Ellipse centre in rectified pixels. */
  readonly cu: number;
  readonly cv: number;
  /** Semi-axes, px, and major-axis angle in image coordinates. */
  readonly a: number;
  readonly b: number;
  readonly angle: number;
}

/** The fill region of a ball: its silhouette ellipse grown by `marginMm`. */
export function ballRegion(
  g: RectifiedGeometry,
  silhouette: SilhouetteGrid | null,
  ballRadius: number,
  p: Vec2,
  marginMm: number,
): InpaintRegion {
  const e = silhouette ? sampleSilhouette(silhouette, p.x, p.y) : null;
  const cx = p.x + (e?.dx ?? 0);
  const cy = p.y + (e?.dy ?? 0);
  const { u, v } = tableToRect(g, cx, cy);
  const s = g.pxPerMm;
  // Table angle θ maps to image angle −θ (v points along −y).
  return {
    cu: u,
    cv: v,
    a: ((e?.a ?? ballRadius) + marginMm) * s,
    b: ((e?.b ?? ballRadius) + marginMm) * s,
    angle: -(e?.angle ?? 0),
  };
}

function inEllipse(r: InpaintRegion, u: number, v: number, grow = 0): boolean {
  const du = u - r.cu;
  const dv = v - r.cv;
  const c = Math.cos(r.angle);
  const s = Math.sin(r.angle);
  const x = du * c + dv * s;
  const y = -du * s + dv * c;
  const a = r.a + grow;
  const b = r.b + grow;
  return (x * x) / (a * a) + (y * y) / (b * b) <= 1;
}

/** Inpaint the regions in a copy of `rgba` (w × h × 4). */
export function inpaintRegions(
  rgba: Uint8Array,
  w: number,
  h: number,
  regions: readonly InpaintRegion[],
  ringPx = 3,
): Uint8Array {
  const out = rgba.slice();
  // Pixels covered by any region (ring samples must avoid them).
  const covered = new Uint8Array(w * h);
  const boxes = regions.map((r) => {
    const ext = Math.max(r.a, r.b) + ringPx + 1;
    return {
      u0: Math.max(0, Math.floor(r.cu - ext)),
      u1: Math.min(w - 1, Math.ceil(r.cu + ext)),
      v0: Math.max(0, Math.floor(r.cv - ext)),
      v1: Math.min(h - 1, Math.ceil(r.cv + ext)),
    };
  });
  regions.forEach((r, k) => {
    const bx = boxes[k];
    if (!bx) return;
    for (let v = bx.v0; v <= bx.v1; v++) {
      for (let u = bx.u0; u <= bx.u1; u++) if (inEllipse(r, u, v)) covered[v * w + u] = 1;
    }
  });
  regions.forEach((r, k) => {
    const bx = boxes[k];
    if (!bx) return;
    // Least squares plane I = c0 + c1·du + c2·dv per channel over the ring.
    let n = 0;
    let su = 0;
    let sv = 0;
    let suu = 0;
    let suv = 0;
    let svv = 0;
    const si = [0, 0, 0];
    const siu = [0, 0, 0];
    const siv = [0, 0, 0];
    for (let v = bx.v0; v <= bx.v1; v++) {
      for (let u = bx.u0; u <= bx.u1; u++) {
        const i = v * w + u;
        if (covered[i] || !inEllipse(r, u, v, ringPx)) continue;
        const du = u - r.cu;
        const dv = v - r.cv;
        n++;
        su += du;
        sv += dv;
        suu += du * du;
        suv += du * dv;
        svv += dv * dv;
        for (let c = 0; c < 3; c++) {
          const val = rgba[i * 4 + c] as number;
          si[c] = (si[c] as number) + val;
          siu[c] = (siu[c] as number) + val * du;
          siv[c] = (siv[c] as number) + val * dv;
        }
      }
    }
    if (n < 6) return;
    // Solve the 3 × 3 normal equations (Cramer's rule).
    const A = [n, su, sv, su, suu, suv, sv, suv, svv];
    const det3 = (m: readonly number[]): number =>
      (m[0] as number) * ((m[4] as number) * (m[8] as number) - (m[5] as number) * (m[7] as number)) -
      (m[1] as number) * ((m[3] as number) * (m[8] as number) - (m[5] as number) * (m[6] as number)) +
      (m[2] as number) * ((m[3] as number) * (m[7] as number) - (m[4] as number) * (m[6] as number));
    const D = det3(A);
    const coef: number[][] = [];
    for (let c = 0; c < 3; c++) {
      const b = [si[c] as number, siu[c] as number, siv[c] as number];
      if (Math.abs(D) < 1e-9) {
        coef.push([(si[c] as number) / n, 0, 0]);
        continue;
      }
      const sol: number[] = [];
      for (let col = 0; col < 3; col++) {
        const M = A.slice();
        for (let row = 0; row < 3; row++) M[row * 3 + col] = b[row] as number;
        sol.push(det3(M) / D);
      }
      coef.push(sol);
    }
    for (let v = bx.v0; v <= bx.v1; v++) {
      for (let u = bx.u0; u <= bx.u1; u++) {
        if (!inEllipse(r, u, v)) continue;
        const i = v * w + u;
        const du = u - r.cu;
        const dv = v - r.cv;
        for (let c = 0; c < 3; c++) {
          const k3 = coef[c] as number[];
          const val = (k3[0] as number) + (k3[1] as number) * du + (k3[2] as number) * dv;
          out[i * 4 + c] = Math.max(0, Math.min(255, Math.round(val)));
        }
      }
    }
  });
  return out;
}
