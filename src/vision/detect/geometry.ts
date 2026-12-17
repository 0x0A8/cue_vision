/**
 * Per-calibration detection geometry (SPEC §6.4, §6.5.1): the 0.5 px/mm rectifier, the
 * detection mask (playing surface inset by 0.6 R, minus pocket openings, minus rectified
 * pixels the camera does not see) and helpers between table mm and rectified pixels.
 * Built once per calibration and cached in the detector state.
 */
import { computePockets } from '../../engine/table/pockets.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import type { StoredCalibration } from '../calib/types.ts';
import type { CvMat, CvModule } from '../cv/types.ts';
import { createRectifier, rectifiedGeometry, type RectifiedGeometry, type Rectifier } from '../rectify/lut.ts';

/** Detection scale: 0.5 px/mm (ball radius ≈ 14 px). */
export const DETECT_PX_PER_MM = 0.5;
/** Rectified margin beyond the cushion noses, mm (only the playing surface is searched). */
const DETECT_MARGIN_MM = 30;

export interface PocketHole {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/**
 * Pocket openings on the cloth: a circle through both jaw points whose centre sits behind the
 * mouth line (radius 1.15 × half the mouth for corners, 1.1 × for sides). Typical commercial
 * pockets cut slightly into the playing surface like this; the dark hole must not be searched.
 */
export function pocketHoles(table: TableSpec): PocketHole[] {
  return computePockets(table).map((p) => {
    const rho = (p.width / 2) * (p.kind === 'corner' ? 1.15 : 1.1);
    const d = Math.sqrt(rho * rho - (p.width / 2) ** 2);
    return { x: p.mouth.x - p.inward.x * d, y: p.mouth.y - p.inward.y * d, r: rho };
  });
}

export interface DetectGeometry {
  readonly key: string;
  readonly g: RectifiedGeometry;
  readonly rectifier: Rectifier;
  readonly width: number;
  readonly height: number;
  /** 1 inside the detection region. */
  readonly mask: Uint8Array;
  /** 255/0 CV_8UC1 copy of `mask`. */
  readonly maskMat: CvMat;
  /** Bounding box of the mask (inclusive-exclusive). */
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
  readonly maskCount: number;
  readonly table: TableSpec;
}

/** Cache key of a calibration: everything the rectification depends on. */
export function calibrationKey(cal: StoredCalibration): string {
  const K = cal.intrinsics;
  const P = cal.pose;
  const T = cal.tableSpec;
  return [
    K.width, K.height, K.fx, K.fy, K.cx, K.cy, K.k1, K.k2,
    ...P.R, P.t.x, P.t.y, P.t.z,
    T.length, T.width, T.ballRadius, T.cornerMouth, T.sideMouth,
  ].join(',');
}

export function createDetectGeometry(cv: CvModule, cal: StoredCalibration): DetectGeometry {
  const table = cal.tableSpec;
  const g = rectifiedGeometry(table, DETECT_PX_PER_MM, DETECT_MARGIN_MM);
  const rectifier = createRectifier(cv, cal.intrinsics, cal.pose, g);
  const W = g.width;
  const H = g.height;
  // Camera coverage: remap an all-white frame; partially mapped edge pixels are dropped.
  const seen = new Uint8Array(W * H);
  {
    const K = cal.intrinsics;
    const white = new cv.Mat(K.height, K.width, cv.CV_8UC1, new cv.Scalar(255));
    const out = new cv.Mat();
    try {
      rectifier.rectify(white, out);
      const d = out.data;
      for (let i = 0; i < W * H; i++) seen[i] = (d[i] as number) >= 250 ? 1 : 0;
    } finally {
      white.delete();
      out.delete();
    }
  }
  const R = table.ballRadius;
  const hx = table.length / 2 - 0.6 * R;
  const hy = table.width / 2 - 0.6 * R;
  const holes = pocketHoles(table).map((h) => ({ ...h, r2: (h.r + 4) ** 2 }));
  // Corner mouth lines: points beyond them (into the pocket) are excluded.
  const a = table.cornerMouth / Math.SQRT2;
  const cornerLimit = table.length / 2 + table.width / 2 - a + 5;
  const mask = new Uint8Array(W * H);
  let u0 = W;
  let v0 = H;
  let u1 = 0;
  let v1 = 0;
  let count = 0;
  const inv = 1 / g.pxPerMm;
  for (let v = 0; v < H; v++) {
    const y = g.y0 - v * inv;
    if (Math.abs(y) > hy) continue;
    for (let u = 0; u < W; u++) {
      const x = g.x0 + u * inv;
      if (Math.abs(x) > hx) continue;
      const i = v * W + u;
      if (!seen[i]) continue;
      if (Math.abs(x) + Math.abs(y) > cornerLimit) continue;
      let inHole = false;
      for (const h of holes) {
        if ((x - h.x) ** 2 + (y - h.y) ** 2 < h.r2) {
          inHole = true;
          break;
        }
      }
      if (inHole) continue;
      mask[i] = 1;
      count++;
      if (u < u0) u0 = u;
      if (v < v0) v0 = v;
      if (u + 1 > u1) u1 = u + 1;
      if (v + 1 > v1) v1 = v + 1;
    }
  }
  const maskMat = new cv.Mat(H, W, cv.CV_8UC1, new cv.Scalar(0));
  const md = maskMat.data;
  for (let i = 0; i < W * H; i++) if (mask[i]) md[i] = 255;
  return {
    key: calibrationKey(cal),
    g,
    rectifier,
    width: W,
    height: H,
    mask,
    maskMat,
    u0: Math.min(u0, u1),
    v0: Math.min(v0, v1),
    u1,
    v1,
    maskCount: count,
    table,
  };
}

export function deleteDetectGeometry(geo: DetectGeometry): void {
  geo.rectifier.delete();
  geo.maskMat.delete();
}

/** Table mm → rectified pixel (continuous; integer = pixel centre). */
export function toPx(geo: DetectGeometry, x: number, y: number): { u: number; v: number } {
  return { u: (x - geo.g.x0) * geo.g.pxPerMm, v: (geo.g.y0 - y) * geo.g.pxPerMm };
}

/** Rectified pixel → table mm. */
export function toMm(geo: DetectGeometry, u: number, v: number): { x: number; y: number } {
  return { x: geo.g.x0 + u / geo.g.pxPerMm, y: geo.g.y0 - v / geo.g.pxPerMm };
}
