/** Planar geometry for calibration: homography DLT, quad centres, pose from a plane homography. */
import {
  mat3Mul,
  mat3MulVec,
  nearestRotation,
  v3Cross,
  v3Len,
  type Mat3,
  type Pose,
  type Vec3,
} from '../rectify/cameraModel.ts';
import { normalEquations, solveLinear } from './linalg.ts';

export interface P2 {
  readonly x: number;
  readonly y: number;
}

/** Hartley normalisation: translate to centroid, scale to mean distance √2. */
function normaliser(pts: readonly P2[]): { T: Mat3; apply: (p: P2) => P2 } {
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let d = 0;
  for (const p of pts) d += Math.hypot(p.x - mx, p.y - my);
  d /= pts.length;
  const s = d > 0 ? Math.SQRT2 / d : 1;
  return {
    T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1],
    apply: (p) => ({ x: s * (p.x - mx), y: s * (p.y - my) }),
  };
}

/**
 * Homography H with dst ~ H · src from ≥ 4 correspondences (normalised DLT, h33 = 1,
 * least squares). Null for degenerate input.
 */
export function homographyDLT(src: readonly P2[], dst: readonly P2[]): Mat3 | null {
  const n = src.length;
  if (n < 4 || dst.length !== n) return null;
  const ns = normaliser(src);
  const nd = normaliser(dst);
  const A = new Float64Array(2 * n * 8);
  const b = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    const s = ns.apply(src[i] as P2);
    const d = nd.apply(dst[i] as P2);
    const r0 = 2 * i * 8;
    A.set([s.x, s.y, 1, 0, 0, 0, -d.x * s.x, -d.x * s.y], r0);
    A.set([0, 0, 0, s.x, s.y, 1, -d.y * s.x, -d.y * s.y], r0 + 8);
    b[2 * i] = d.x;
    b[2 * i + 1] = d.y;
  }
  const { ata, atb } = normalEquations(A, b, 2 * n, 8);
  const h = solveLinear(ata, atb, 8);
  if (!h) return null;
  const Hn: Mat3 = [h[0] as number, h[1] as number, h[2] as number, h[3] as number, h[4] as number, h[5] as number, h[6] as number, h[7] as number, 1];
  // H = Td⁻¹ · Hn · Ts
  const Td = nd.T;
  const TdInv: Mat3 = [1 / Td[0], 0, -Td[2] / Td[0], 0, 1 / Td[4], -Td[5] / Td[4], 0, 0, 1];
  const H = mat3Mul(mat3Mul(TdInv, Hn), ns.T);
  const s = H[8];
  if (Math.abs(s) < 1e-300) return null;
  return H.map((v) => v / s) as unknown as Mat3;
}

/** Affine map dst ≈ A · src from exactly 3 (or more, least squares) correspondences. */
export function affineFit(src: readonly P2[], dst: readonly P2[]): Mat3 | null {
  const n = src.length;
  if (n < 3) return null;
  const A = new Float64Array(2 * n * 6);
  const b = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    const s = src[i] as P2;
    const d = dst[i] as P2;
    A.set([s.x, s.y, 1, 0, 0, 0], 12 * i);
    A.set([0, 0, 0, s.x, s.y, 1], 12 * i + 6);
    b[2 * i] = d.x;
    b[2 * i + 1] = d.y;
  }
  const { ata, atb } = normalEquations(A, b, 2 * n, 6);
  const h = solveLinear(ata, atb, 6);
  if (!h) return null;
  return [h[0] as number, h[1] as number, h[2] as number, h[3] as number, h[4] as number, h[5] as number, 0, 0, 1];
}

/**
 * Reflected similarity (mirror in y, rotation, uniform scale, translation) mapping two points
 * exactly. Seen from a camera above it, the table plane (x, y, z up) maps to image coordinates
 * (y down) with reversed orientation, so a proper similarity would mirror the directions
 * across the line through the two points.
 */
export function similarityFit(src: readonly P2[], dst: readonly P2[]): Mat3 | null {
  const a = src[0];
  const b = src[1];
  const c = dst[0];
  const d = dst[1];
  if (!a || !b || !c || !d) return null;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const dx = d.x - c.x;
  const dy = d.y - c.y;
  const den = sx * sx + sy * sy;
  if (den < 1e-18) return null;
  // Complex ratio (dx + i dy) / (sx - i sy), applied to conj(p - a).
  const re = (dx * sx - dy * sy) / den;
  const im = (dx * sy + dy * sx) / den;
  return [re, im, c.x - (re * a.x + im * a.y), im, -re, c.y - (im * a.x - re * a.y), 0, 0, 1];
}

export function applyH(H: Mat3, p: P2): P2 {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

/** Intersection of the diagonals of a quad: the exact image of the square's centre (pinhole). */
export function quadCentre(q: readonly [P2, P2, P2, P2]): P2 {
  const [a, b, c, d] = q;
  // Lines a-c and b-d.
  const x1 = a.x;
  const y1 = a.y;
  const x2 = c.x;
  const y2 = c.y;
  const x3 = b.x;
  const y3 = b.y;
  const x4 = d.x;
  const y4 = d.y;
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-12) return { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
}

/**
 * Camera pose from a homography Hn mapping plane points (X, Y) on z = c to *normalised*
 * (undistorted, K-free) image coordinates. Chooses the sign that puts the plane in front.
 */
export function poseFromPlaneHomography(Hn: Mat3, c: number): Pose | null {
  const h1: Vec3 = { x: Hn[0], y: Hn[3], z: Hn[6] };
  const h2: Vec3 = { x: Hn[1], y: Hn[4], z: Hn[7] };
  const h3: Vec3 = { x: Hn[2], y: Hn[5], z: Hn[8] };
  const n1 = v3Len(h1);
  const n2 = v3Len(h2);
  if (n1 < 1e-15 || n2 < 1e-15) return null;
  let lambda = 2 / (n1 + n2);
  if (h3.z * lambda < 0) lambda = -lambda;
  const r1 = { x: h1.x * lambda, y: h1.y * lambda, z: h1.z * lambda };
  const r2 = { x: h2.x * lambda, y: h2.y * lambda, z: h2.z * lambda };
  const r3 = v3Cross(r1, r2);
  const M: Mat3 = [r1.x, r2.x, r3.x, r1.y, r2.y, r3.y, r1.z, r2.z, r3.z];
  let R: Mat3;
  try {
    R = nearestRotation(M);
  } catch {
    return null;
  }
  const tp = { x: h3.x * lambda, y: h3.y * lambda, z: h3.z * lambda };
  // X_cam = R·(X, Y, c) + t = X r1 + Y r2 + c r3 + t  ⇒  t = t' − c r3.
  const r3n = mat3MulVec(R, { x: 0, y: 0, z: 1 });
  return { R, t: { x: tp.x - c * r3n.x, y: tp.y - c * r3n.y, z: tp.z - c * r3n.z } };
}
