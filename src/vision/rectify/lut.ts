/**
 * Rectification onto the ball-centre plane z = R (SPEC §6.4). Every output pixel (u, v) is the
 * table point X = (x0 + u/s, y0 − v/s, z), projected through the full camera model (pose +
 * radial distortion) to find its source pixel. The map is built once per pose; each frame then
 * costs one `cv.remap`.
 *
 * Rectified image orientation: u (right) = +x (towards the foot), v (down) = −y, i.e. the table
 * seen from above with the head end on the left and the left rail (+y) at the top. Integer
 * (u, v) are pixel centres.
 */
import type { TableSpec } from '../../engine/table/spec.ts';
import type { CvMat, CvModule } from '../cv/types.ts';
import { maxUndistortedRadius, type Intrinsics, type Pose } from './cameraModel.ts';

export interface RectifiedGeometry {
  /** Output scale, pixels per mm. */
  readonly pxPerMm: number;
  /** Margin beyond the cushion noses, mm. */
  readonly marginMm: number;
  readonly width: number;
  readonly height: number;
  /** Table x of pixel column u = 0. */
  readonly x0: number;
  /** Table y of pixel row v = 0 (y decreases downwards). */
  readonly y0: number;
  /** Height of the rectification plane above the cloth, mm (ball-centre plane by default). */
  readonly planeZ: number;
}

export const DEFAULT_RECT_MARGIN_MM = 60;

export function rectifiedGeometry(
  table: TableSpec,
  pxPerMm = 0.5,
  marginMm = DEFAULT_RECT_MARGIN_MM,
  planeZ = table.ballRadius,
): RectifiedGeometry {
  const w = table.length + 2 * marginMm;
  const h = table.width + 2 * marginMm;
  return {
    pxPerMm,
    marginMm,
    width: Math.round(w * pxPerMm) + 1,
    height: Math.round(h * pxPerMm) + 1,
    x0: -w / 2,
    y0: h / 2,
    planeZ,
  };
}

export function rectToTable(g: RectifiedGeometry, u: number, v: number): { x: number; y: number } {
  return { x: g.x0 + u / g.pxPerMm, y: g.y0 - v / g.pxPerMm };
}

export function tableToRect(g: RectifiedGeometry, x: number, y: number): { u: number; v: number } {
  return { u: (x - g.x0) * g.pxPerMm, v: (g.y0 - y) * g.pxPerMm };
}

/** Value written for output pixels with no source pixel (behind the camera / beyond the fold). */
export const UNMAPPED = -10000;

/** Remap maps (source pixel x and y per rectified pixel), pure TS. */
export function buildRemapMaps(
  K: Intrinsics,
  pose: Pose,
  g: RectifiedGeometry,
): { mapX: Float32Array; mapY: Float32Array } {
  const n = g.width * g.height;
  const mapX = new Float32Array(n);
  const mapY = new Float32Array(n);
  const R = pose.R;
  const t = pose.t;
  const z = g.planeZ;
  const rmax = maxUndistortedRadius(K.k1, K.k2);
  const rmax2 = rmax * rmax;
  const inv = 1 / g.pxPerMm;
  for (let v = 0; v < g.height; v++) {
    const y = g.y0 - v * inv;
    // Row-constant parts of X_cam = R·(x, y, z) + t.
    const bx = R[1] * y + R[2] * z + t.x;
    const by = R[4] * y + R[5] * z + t.y;
    const bz = R[7] * y + R[8] * z + t.z;
    for (let u = 0; u < g.width; u++) {
      const x = g.x0 + u * inv;
      const cx = R[0] * x + bx;
      const cy = R[3] * x + by;
      const cz = R[6] * x + bz;
      const i = v * g.width + u;
      if (cz <= 1e-6) {
        mapX[i] = UNMAPPED;
        mapY[i] = UNMAPPED;
        continue;
      }
      const xn = cx / cz;
      const yn = cy / cz;
      const r2 = xn * xn + yn * yn;
      if (r2 > rmax2) {
        mapX[i] = UNMAPPED;
        mapY[i] = UNMAPPED;
        continue;
      }
      const d = 1 + K.k1 * r2 + K.k2 * r2 * r2;
      mapX[i] = K.fx * xn * d + K.cx;
      mapY[i] = K.fy * yn * d + K.cy;
    }
  }
  return { mapX, mapY };
}

/**
 * OpenCV rectifier: fixed-point maps (convertMaps → CV_16SC2 + CV_16UC1) built once, then
 * `rectify` per frame with INTER_LINEAR. Call `delete()` when done.
 */
export interface Rectifier {
  readonly geometry: RectifiedGeometry;
  /** Remap `src` (any channel count) into `dst` (allocated by OpenCV as needed). */
  rectify(src: CvMat, dst: CvMat): void;
  delete(): void;
}

export function createRectifier(cv: CvModule, K: Intrinsics, pose: Pose, g: RectifiedGeometry): Rectifier {
  const { mapX, mapY } = buildRemapMaps(K, pose, g);
  const mx = cv.matFromArray(g.height, g.width, cv.CV_32FC1, mapX);
  const my = cv.matFromArray(g.height, g.width, cv.CV_32FC1, mapY);
  const m1 = new cv.Mat();
  const m2 = new cv.Mat();
  try {
    cv.convertMaps(mx, my, m1, m2, cv.CV_16SC2, false);
  } catch (err) {
    m1.delete();
    m2.delete();
    throw err;
  } finally {
    mx.delete();
    my.delete();
  }
  const black = new cv.Scalar(0, 0, 0, 0);
  return {
    geometry: g,
    rectify(src: CvMat, dst: CvMat): void {
      cv.remap(src, dst, m1, m2, cv.INTER_LINEAR, cv.BORDER_CONSTANT, black);
    },
    delete(): void {
      m1.delete();
      m2.delete();
    },
  };
}
