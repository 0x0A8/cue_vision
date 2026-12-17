/**
 * Pinhole camera with Brown radial distortion (k1, k2). The single source of truth for
 * projection, shared by the synthetic renderer (tools/synth) and the vision pipeline.
 *
 * Conventions:
 * - World = table frame (mm): origin at the centre of the playing surface, +x to the foot,
 *   +y to the left seen from the head end, z up from the cloth.
 * - Camera frame (OpenCV): x right, y down, z forward. X_cam = R · X_world + t.
 * - Pixels: integer coordinates are pixel centres (OpenCV convention), u right, v down.
 * - Distortion acts on normalised coordinates: x_d = x · (1 + k1 r² + k2 r⁴).
 */
import type { Vec3 } from '../../engine/table/markers.ts';

export type { Vec3 };

/** Row-major 3 × 3 matrix. */
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

export interface Intrinsics {
  /** Image size in pixels. */
  readonly width: number;
  readonly height: number;
  readonly fx: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
  readonly k1: number;
  readonly k2: number;
}

/** World → camera rigid transform: X_cam = R · X_world + t. */
export interface Pose {
  readonly R: Mat3;
  readonly t: Vec3;
}

export interface Pixel {
  readonly u: number;
  readonly v: number;
}

export interface Ray {
  readonly origin: Vec3;
  /** Unit direction in world coordinates. */
  readonly dir: Vec3;
}

// ---------------------------------------------------------------------------------------------
// Small linear algebra

export const IDENTITY3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mat3Mul(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export function mat3Transpose(a: Mat3): Mat3 {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
}

export function mat3MulVec(a: Mat3, v: Vec3): Vec3 {
  return {
    x: a[0] * v.x + a[1] * v.y + a[2] * v.z,
    y: a[3] * v.x + a[4] * v.y + a[5] * v.z,
    z: a[6] * v.x + a[7] * v.y + a[8] * v.z,
  };
}

export function mat3Det(a: Mat3): number {
  return (
    a[0] * (a[4] * a[8] - a[5] * a[7]) -
    a[1] * (a[3] * a[8] - a[5] * a[6]) +
    a[2] * (a[3] * a[7] - a[4] * a[6])
  );
}

export function mat3Inverse(a: Mat3): Mat3 {
  const d = mat3Det(a);
  if (Math.abs(d) < 1e-300) throw new Error('singular 3x3 matrix');
  const i = 1 / d;
  return [
    (a[4] * a[8] - a[5] * a[7]) * i,
    (a[2] * a[7] - a[1] * a[8]) * i,
    (a[1] * a[5] - a[2] * a[4]) * i,
    (a[5] * a[6] - a[3] * a[8]) * i,
    (a[0] * a[8] - a[2] * a[6]) * i,
    (a[2] * a[3] - a[0] * a[5]) * i,
    (a[3] * a[7] - a[4] * a[6]) * i,
    (a[1] * a[6] - a[0] * a[7]) * i,
    (a[0] * a[4] - a[1] * a[3]) * i,
  ];
}

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const v3Add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const v3Sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const v3Scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const v3Dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const v3Cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const v3Len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export function v3Norm(a: Vec3): Vec3 {
  const l = v3Len(a);
  if (l === 0) throw new Error('cannot normalize zero vector');
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

/** Rotation matrix from an axis-angle vector (OpenCV Rodrigues). */
export function rodrigues(r: Vec3): Mat3 {
  const th = v3Len(r);
  if (th < 1e-12) {
    // First-order: I + [r]x
    return [1, -r.z, r.y, r.z, 1, -r.x, -r.y, r.x, 1];
  }
  const kx = r.x / th;
  const ky = r.y / th;
  const kz = r.z / th;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const C = 1 - c;
  return [
    c + kx * kx * C,
    kx * ky * C - kz * s,
    kx * kz * C + ky * s,
    ky * kx * C + kz * s,
    c + ky * ky * C,
    ky * kz * C - kx * s,
    kz * kx * C - ky * s,
    kz * ky * C + kx * s,
    c + kz * kz * C,
  ];
}

/** Axis-angle vector from a rotation matrix (inverse Rodrigues), robust near 0 and π. */
export function rodriguesInverse(R: Mat3): Vec3 {
  const cos = Math.min(1, Math.max(-1, (R[0] + R[4] + R[8] - 1) / 2));
  const th = Math.acos(cos);
  const wx = R[7] - R[5];
  const wy = R[2] - R[6];
  const wz = R[3] - R[1];
  if (th < 1e-9) return { x: wx / 2, y: wy / 2, z: wz / 2 };
  if (Math.PI - th > 1e-4) {
    const f = th / (2 * Math.sin(th));
    return { x: wx * f, y: wy * f, z: wz * f };
  }
  // Near π: axis from the symmetric part, sign from the skew part.
  const xx = Math.sqrt(Math.max(0, (R[0] + 1) / 2));
  const yy = Math.sqrt(Math.max(0, (R[4] + 1) / 2));
  const zz = Math.sqrt(Math.max(0, (R[8] + 1) / 2));
  let ax: Vec3;
  if (xx >= yy && xx >= zz) ax = { x: xx, y: (R[1] + R[3]) / (4 * xx), z: (R[2] + R[6]) / (4 * xx) };
  else if (yy >= zz) ax = { x: (R[1] + R[3]) / (4 * yy), y: yy, z: (R[5] + R[7]) / (4 * yy) };
  else ax = { x: (R[2] + R[6]) / (4 * zz), y: (R[5] + R[7]) / (4 * zz), z: zz };
  if (ax.x * wx + ax.y * wy + ax.z * wz < 0) ax = v3Scale(ax, -1);
  const n = v3Norm(ax);
  return v3Scale(n, th);
}

/** Nearest rotation matrix (polar decomposition by Newton iteration R ← (R + R⁻ᵀ) / 2). */
export function nearestRotation(M: Mat3): Mat3 {
  let R = M;
  for (let i = 0; i < 30; i++) {
    const inv = mat3Transpose(mat3Inverse(R));
    const next = R.map((v, j) => (v + (inv[j] as number)) / 2) as unknown as Mat3;
    let diff = 0;
    for (let j = 0; j < 9; j++) diff = Math.max(diff, Math.abs((next[j] as number) - (R[j] as number)));
    R = next;
    if (diff < 1e-14) break;
  }
  return R;
}

// ---------------------------------------------------------------------------------------------
// Camera model

/** Pinhole intrinsics from image size and horizontal field of view (no distortion). */
export function intrinsicsFromHfov(width: number, height: number, hfovDeg: number): Intrinsics {
  const f = width / 2 / Math.tan((hfovDeg * Math.PI) / 360);
  return { width, height, fx: f, fy: f, cx: (width - 1) / 2, cy: (height - 1) / 2, k1: 0, k2: 0 };
}

/** Horizontal field of view (degrees) implied by fx. */
export function hfovDeg(K: Intrinsics): number {
  return (360 / Math.PI) * Math.atan(K.width / 2 / K.fx);
}

/**
 * Largest undistorted radius where the distortion stays monotonic (the radius maps one-to-one
 * to pixels below it). Infinity when it is monotonic everywhere.
 */
export function maxUndistortedRadius(k1: number, k2: number): number {
  // d/dr [r + k1 r³ + k2 r⁵] = 1 + 3 k1 s + 5 k2 s², s = r². Smallest positive root.
  let s = Number.POSITIVE_INFINITY;
  if (Math.abs(k2) < 1e-15) {
    if (k1 < 0) s = -1 / (3 * k1);
  } else {
    const disc = 9 * k1 * k1 - 20 * k2;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      for (const root of [(-3 * k1 - sq) / (10 * k2), (-3 * k1 + sq) / (10 * k2)]) {
        if (root > 0 && root < s) s = root;
      }
    }
  }
  // Stay a little inside the fold, where the mapping is still well conditioned.
  return Number.isFinite(s) ? Math.sqrt(s) * 0.98 : Number.POSITIVE_INFINITY;
}

/** Radial distortion factor 1 + k1 r² + k2 r⁴ for squared undistorted radius r2. */
export function distortionFactor(r2: number, k1: number, k2: number): number {
  return 1 + k1 * r2 + k2 * r2 * r2;
}

/**
 * Undistorted radius for a distorted radius rd (Newton on r + k1 r³ + k2 r⁵ = rd).
 * Returns NaN when rd lies beyond the fold (no monotonic preimage).
 */
export function undistortRadius(rd: number, k1: number, k2: number): number {
  if (k1 === 0 && k2 === 0) return rd;
  const rmax = maxUndistortedRadius(k1, k2);
  if (Number.isFinite(rmax)) {
    const fmax = rmax * distortionFactor(rmax * rmax, k1, k2);
    if (rd > fmax) return Number.NaN;
  }
  let r = rd;
  for (let i = 0; i < 20; i++) {
    const r2 = r * r;
    const f = r * distortionFactor(r2, k1, k2) - rd;
    const df = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2;
    const step = f / df;
    r -= step;
    if (r < 0) r = 0;
    if (r > rmax) r = rmax;
    if (Math.abs(step) < 1e-13) break;
  }
  return r;
}

export function worldToCamera(pose: Pose, X: Vec3): Vec3 {
  const R = pose.R;
  return {
    x: R[0] * X.x + R[1] * X.y + R[2] * X.z + pose.t.x,
    y: R[3] * X.x + R[4] * X.y + R[5] * X.z + pose.t.y,
    z: R[6] * X.x + R[7] * X.y + R[8] * X.z + pose.t.z,
  };
}

/** Camera centre in world (table) coordinates: C = −Rᵀ t. */
export function cameraCentre(pose: Pose): Vec3 {
  return v3Scale(mat3MulVec(mat3Transpose(pose.R), pose.t), -1);
}

/** Optical axis (camera +z) in world coordinates. */
export function opticalAxis(pose: Pose): Vec3 {
  return { x: pose.R[6], y: pose.R[7], z: pose.R[8] };
}

/** Angle between the optical axis and straight down (radians). 0 = perfectly overhead. */
export function tiltFromVertical(pose: Pose): number {
  const a = opticalAxis(pose);
  return Math.acos(Math.min(1, Math.max(-1, -a.z)));
}

/** Normalised camera coordinates → pixel, with distortion. Null beyond the distortion fold. */
export function normalizedToPixel(K: Intrinsics, x: number, y: number): Pixel | null {
  const r2 = x * x + y * y;
  const rmax = maxUndistortedRadius(K.k1, K.k2);
  if (r2 > rmax * rmax) return null;
  const d = distortionFactor(r2, K.k1, K.k2);
  return { u: K.fx * x * d + K.cx, v: K.fy * y * d + K.cy };
}

/** Pixel → undistorted normalised coordinates. Null beyond the distortion fold. */
export function pixelToNormalized(K: Intrinsics, u: number, v: number): { x: number; y: number } | null {
  const xd = (u - K.cx) / K.fx;
  const yd = (v - K.cy) / K.fy;
  const rd = Math.hypot(xd, yd);
  if (rd === 0) return { x: 0, y: 0 };
  const r = undistortRadius(rd, K.k1, K.k2);
  if (Number.isNaN(r)) return null;
  const s = r / rd;
  return { x: xd * s, y: yd * s };
}

/** World point → pixel. Null when behind the camera or beyond the distortion fold. */
export function project(K: Intrinsics, pose: Pose, X: Vec3): Pixel | null {
  const c = worldToCamera(pose, X);
  if (c.z <= 1e-9) return null;
  return normalizedToPixel(K, c.x / c.z, c.y / c.z);
}

/** Pixel → viewing ray in world coordinates. Null beyond the distortion fold. */
export function pixelRay(K: Intrinsics, pose: Pose, u: number, v: number): Ray | null {
  const n = pixelToNormalized(K, u, v);
  if (!n) return null;
  const Rt = mat3Transpose(pose.R);
  const dir = v3Norm(mat3MulVec(Rt, { x: n.x, y: n.y, z: 1 }));
  return { origin: cameraCentre(pose), dir };
}

/** Ray ∩ horizontal plane z = c (forward hits only). */
export function rayPlaneZ(ray: Ray, c: number): Vec3 | null {
  if (Math.abs(ray.dir.z) < 1e-12) return null;
  const s = (c - ray.origin.z) / ray.dir.z;
  if (s <= 0) return null;
  return v3Add(ray.origin, v3Scale(ray.dir, s));
}

/** Pixel → point on the plane z = c. */
export function pixelToPlane(K: Intrinsics, pose: Pose, u: number, v: number, c: number): Vec3 | null {
  const ray = pixelRay(K, pose, u, v);
  return ray ? rayPlaneZ(ray, c) : null;
}

/** Camera matrix K as a Mat3 (ignores distortion). */
export function cameraMatrix(K: Intrinsics): Mat3 {
  return [K.fx, 0, K.cx, 0, K.fy, K.cy, 0, 0, 1];
}

/**
 * Homography from the plane z = c, (X, Y, 1), to *undistorted* pixels (homogeneous):
 * H = Kmat · [r1 r2 (c·r3 + t)].
 */
export function homographyPlaneZ(K: Intrinsics, pose: Pose, c: number): Mat3 {
  const R = pose.R;
  const t = pose.t;
  const M: Mat3 = [
    R[0], R[1], c * R[2] + t.x,
    R[3], R[4], c * R[5] + t.y,
    R[6], R[7], c * R[8] + t.z,
  ];
  return mat3Mul(cameraMatrix(K), M);
}

/** Apply a homography to (x, y). */
export function applyHomography(H: Mat3, x: number, y: number): { x: number; y: number } {
  const w = H[6] * x + H[7] * y + H[8];
  return { x: (H[0] * x + H[1] * y + H[2]) / w, y: (H[3] * x + H[4] * y + H[5]) / w };
}

/**
 * Pose looking from `eye` towards `target`. `upHint` is the world direction that should appear
 * as "up" in the image (camera −y); it must not be parallel to the viewing direction.
 */
export function lookAt(eye: Vec3, target: Vec3, upHint: Vec3): Pose {
  const zc = v3Norm(v3Sub(target, eye));
  const xc = v3Norm(v3Cross(zc, upHint));
  const yc = v3Cross(zc, xc);
  const R: Mat3 = [xc.x, xc.y, xc.z, yc.x, yc.y, yc.z, zc.x, zc.y, zc.z];
  return { R, t: v3Scale(mat3MulVec(R, eye), -1) };
}

/** Pose from an axis-angle rotation and translation. */
export function poseFromRvec(rvec: Vec3, t: Vec3): Pose {
  return { R: rodrigues(rvec), t };
}

/**
 * Local image scale (pixels per mm) of the plane z = c at a world point: the smaller singular
 * value of the 2 × 2 Jacobian d(u, v)/d(x, y), by central differences. Null when unprojectable.
 */
export function planeScaleAt(K: Intrinsics, pose: Pose, x: number, y: number, c: number): number | null {
  const h = 1;
  const px = project(K, pose, v3(x + h, y, c));
  const nx = project(K, pose, v3(x - h, y, c));
  const py = project(K, pose, v3(x, y + h, c));
  const ny = project(K, pose, v3(x, y - h, c));
  if (!px || !nx || !py || !ny) return null;
  const a = (px.u - nx.u) / (2 * h);
  const b = (py.u - ny.u) / (2 * h);
  const cc = (px.v - nx.v) / (2 * h);
  const d = (py.v - ny.v) / (2 * h);
  // Singular values of [[a b][c d]].
  const s1 = a * a + b * b + cc * cc + d * d;
  const det = a * d - b * cc;
  const disc = Math.sqrt(Math.max(0, s1 * s1 - 4 * det * det));
  return Math.sqrt(Math.max(0, (s1 - disc) / 2));
}
