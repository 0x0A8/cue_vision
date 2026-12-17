import { describe, expect, it } from 'vitest';
import {
  applyHomography,
  cameraCentre,
  distortionFactor,
  homographyPlaneZ,
  hfovDeg,
  intrinsicsFromHfov,
  lookAt,
  mat3Det,
  mat3Inverse,
  mat3Mul,
  maxUndistortedRadius,
  nearestRotation,
  pixelRay,
  pixelToNormalized,
  pixelToPlane,
  project,
  rodrigues,
  rodriguesInverse,
  tiltFromVertical,
  undistortRadius,
  v3,
  type Intrinsics,
} from './cameraModel.ts';

const K: Intrinsics = { ...intrinsicsFromHfov(1920, 1080, 68), k1: -0.06, k2: 0.01 };
const pose = lookAt(v3(-2600, 300, 2900), v3(150, -40, 0), v3(1, 0, 0));

describe('cameraModel', () => {
  it('derives intrinsics from the horizontal field of view', () => {
    expect(hfovDeg(K)).toBeCloseTo(68, 9);
    expect(K.cx).toBe(959.5);
    expect(K.cy).toBe(539.5);
  });

  it('lookAt places the camera at the eye, looking at the target', () => {
    const C = cameraCentre(pose);
    expect(C.x).toBeCloseTo(-2600, 6);
    expect(C.y).toBeCloseTo(300, 6);
    expect(C.z).toBeCloseTo(2900, 6);
    const p = project(K, pose, v3(150, -40, 0));
    expect(p?.u).toBeCloseTo(K.cx, 6);
    expect(p?.v).toBeCloseTo(K.cy, 6);
    expect(tiltFromVertical(pose)).toBeGreaterThan(0.6);
    expect(tiltFromVertical(lookAt(v3(0, 0, 3000), v3(0, 0, 0), v3(1, 0, 0)))).toBeCloseTo(0, 9);
  });

  it('distortion and undistortion of the radius invert each other', () => {
    const rMax = maxUndistortedRadius(K.k1, K.k2);
    for (const r of [0, 0.1, 0.4, 0.7, Math.min(0.9, rMax * 0.95)]) {
      const rd = r * distortionFactor(r * r, K.k1, K.k2);
      expect(undistortRadius(rd, K.k1, K.k2)).toBeCloseTo(r, 9);
    }
  });

  it('project and pixelRay round trip on table planes', () => {
    for (const X of [v3(0, 0, 28.575), v3(1200, 600, 28.575), v3(-1100, -560, 0), v3(900, -300, 38)]) {
      const p = project(K, pose, X);
      expect(p).not.toBeNull();
      if (!p) continue;
      const back = pixelToPlane(K, pose, p.u, p.v, X.z);
      expect(back?.x).toBeCloseTo(X.x, 6);
      expect(back?.y).toBeCloseTo(X.y, 6);
      const ray = pixelRay(K, pose, p.u, p.v);
      expect(ray?.origin.x).toBeCloseTo(-2600, 6);
      const n = pixelToNormalized(K, p.u, p.v);
      expect(n).not.toBeNull();
    }
  });

  it('rodrigues and its inverse agree; nearestRotation orthonormalises', () => {
    for (const r of [v3(0.1, -0.2, 0.3), v3(0, 0, 0), v3(2.5, 0.4, -1.1), v3(0, Math.PI - 1e-4, 0)]) {
      const R = rodrigues(r);
      expect(mat3Det(R)).toBeCloseTo(1, 12);
      const r2 = rodriguesInverse(R);
      const R2 = rodrigues(r2);
      R.forEach((x, i) => expect(R2[i]).toBeCloseTo(x, 6));
    }
    const R = rodrigues(v3(0.3, 0.2, -0.5));
    const noisy = R.map((x, i) => x + (i % 3 === 0 ? 1e-3 : -5e-4)) as unknown as typeof R;
    const Q = nearestRotation(noisy);
    expect(mat3Det(Q)).toBeCloseTo(1, 9);
    Q.forEach((x, i) => expect(x).toBeCloseTo(R[i] as number, 2));
    const I = mat3Mul(R, mat3Inverse(R));
    I.forEach((x, i) => expect(x).toBeCloseTo(i % 4 === 0 ? 1 : 0, 12));
  });

  it('the plane homography matches the distortion-free projection', () => {
    const K0: Intrinsics = { ...K, k1: 0, k2: 0 };
    const H = homographyPlaneZ(K0, pose, 28.575);
    const X = v3(700, -250, 28.575);
    const p = project(K0, pose, X);
    const h = applyHomography(H, X.x, X.y);
    expect(h.x).toBeCloseTo(p?.u ?? Number.NaN, 6);
    expect(h.y).toBeCloseTo(p?.v ?? Number.NaN, 6);
  });
});
