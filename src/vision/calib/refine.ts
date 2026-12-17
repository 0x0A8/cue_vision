/**
 * Levenberg-Marquardt refinement of camera pose + focal length + k1 from 3D↔2D point
 * correspondences, with weak Gaussian priors on f and k1 (SPEC §6.2.4). Our replacement for
 * the calibrateCamera function missing from the OpenCV.js build.
 */
import {
  mat3Mul,
  project,
  rodrigues,
  type Intrinsics,
  type Pose,
  type Vec3,
} from '../rectify/cameraModel.ts';
import { solveLinear } from './linalg.ts';

export interface Observation {
  readonly X: Vec3;
  readonly u: number;
  readonly v: number;
  /** Relative confidence (1 = nominal corner noise). Default 1. */
  readonly weight?: number;
}

export interface RefineOptions {
  readonly refineFocal?: boolean;
  readonly refineK1?: boolean;
  /** Prior mean of f (px); defaults to the initial fx. */
  readonly fPrior?: number;
  /** Prior sigma of f relative to fPrior (default 0.15). */
  readonly fSigmaRel?: number;
  readonly k1Prior?: number;
  /** Prior sigma of k1 (default 0.1). */
  readonly k1Sigma?: number;
  /** Expected corner noise in px; scales the priors against the data (default 0.3). */
  readonly pixelSigma?: number;
  /** Huber threshold in px (default 2). */
  readonly huber?: number;
  readonly maxIterations?: number;
}

export interface RefineResult {
  readonly pose: Pose;
  readonly intrinsics: Intrinsics;
  /** Unweighted reprojection RMS over all observations, px. */
  readonly rms: number;
  /** Per-observation reprojection error, px. */
  readonly errors: readonly number[];
  readonly iterations: number;
}

const BAD = 1e3;

export function reprojectionErrors(K: Intrinsics, pose: Pose, obs: readonly Observation[]): number[] {
  return obs.map((o) => {
    const p = project(K, pose, o.X);
    return p ? Math.hypot(p.u - o.u, p.v - o.v) : BAD;
  });
}

export function rmsOf(errors: readonly number[]): number {
  if (errors.length === 0) return 0;
  let s = 0;
  for (const e of errors) s += e * e;
  return Math.sqrt(s / errors.length);
}

export function refineCamera(
  K0: Intrinsics,
  pose0: Pose,
  obs: readonly Observation[],
  opts: RefineOptions = {},
): RefineResult {
  const freeF = opts.refineFocal ?? true;
  const freeK1 = opts.refineK1 ?? true;
  const fPrior = opts.fPrior ?? K0.fx;
  const fSigma = (opts.fSigmaRel ?? 0.15) * fPrior;
  const k1Prior = opts.k1Prior ?? 0;
  const k1Sigma = opts.k1Sigma ?? 0.1;
  const sigPx = opts.pixelSigma ?? 0.3;
  const huber = opts.huber ?? 2;
  const maxIt = opts.maxIterations ?? 60;
  const aspect = K0.fy / K0.fx;

  // Parameter vector: δrot(3), t(3), f, k1.
  const free = [true, true, true, true, true, true, freeF, freeK1];
  const idx: number[] = [];
  free.forEach((f, i) => {
    if (f) idx.push(i);
  });
  const n = idx.length;
  let R0 = pose0.R;
  let p = [0, 0, 0, pose0.t.x, pose0.t.y, pose0.t.z, K0.fx, K0.k1];

  const build = (q: readonly number[]): { K: Intrinsics; pose: Pose } => {
    const dR = rodrigues({ x: q[0] as number, y: q[1] as number, z: q[2] as number });
    const f = q[6] as number;
    return {
      K: { ...K0, fx: f, fy: f * aspect, k1: q[7] as number },
      pose: { R: mat3Mul(dR, R0), t: { x: q[3] as number, y: q[4] as number, z: q[5] as number } },
    };
  };
  const m = obs.length * 2 + (freeF ? 1 : 0) + (freeK1 ? 1 : 0);
  const residuals = (q: readonly number[], weights: Float64Array | null): Float64Array => {
    const { K, pose } = build(q);
    const r = new Float64Array(m);
    obs.forEach((o, i) => {
      const pr = project(K, pose, o.X);
      const w = Math.sqrt((weights ? (weights[i] as number) : 1) * (o.weight ?? 1));
      r[2 * i] = pr ? (pr.u - o.u) * w : BAD;
      r[2 * i + 1] = pr ? (pr.v - o.v) * w : BAD;
    });
    let k = obs.length * 2;
    if (freeF) r[k++] = (sigPx * ((q[6] as number) - fPrior)) / fSigma;
    if (freeK1) r[k] = (sigPx * ((q[7] as number) - k1Prior)) / k1Sigma;
    return r;
  };
  const cost = (r: Float64Array): number => {
    let s = 0;
    for (const v of r) s += v * v;
    return s;
  };
  const steps = [1e-6, 1e-6, 1e-6, 1e-3, 1e-3, 1e-3, 1e-2, 1e-6];

  let lambda = 1e-3;
  let it = 0;
  const weights = new Float64Array(obs.length).fill(1);
  const updateWeights = (q: readonly number[]): void => {
    const { K, pose } = build(q);
    const errs = reprojectionErrors(K, pose, obs);
    errs.forEach((e, i) => {
      weights[i] = e <= huber ? 1 : huber / e;
    });
  };
  updateWeights(p);
  let r = residuals(p, weights);
  let c = cost(r);
  for (; it < maxIt; it++) {
    // Numeric Jacobian (forward differences).
    const J = new Float64Array(m * n);
    for (let j = 0; j < n; j++) {
      const pi = idx[j] as number;
      const q = p.slice();
      q[pi] = (q[pi] as number) + (steps[pi] as number);
      const rq = residuals(q, weights);
      for (let i = 0; i < m; i++) J[i * n + j] = ((rq[i] as number) - (r[i] as number)) / (steps[pi] as number);
    }
    const JtJ = new Float64Array(n * n);
    const Jtr = new Float64Array(n);
    for (let i = 0; i < m; i++) {
      const ri = r[i] as number;
      for (let a = 0; a < n; a++) {
        const ja = J[i * n + a] as number;
        if (ja === 0) continue;
        Jtr[a] = (Jtr[a] as number) + ja * ri;
        for (let b = a; b < n; b++) JtJ[a * n + b] = (JtJ[a * n + b] as number) + ja * (J[i * n + b] as number);
      }
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < a; b++) JtJ[a * n + b] = JtJ[b * n + a] as number;
    let improved = false;
    for (let tries = 0; tries < 10; tries++) {
      const A = Float64Array.from(JtJ);
      for (let a = 0; a < n; a++) A[a * n + a] = (A[a * n + a] as number) * (1 + lambda) + 1e-12;
      const neg = Jtr.map((v) => -v);
      const delta = solveLinear(A, neg, n);
      if (!delta) {
        lambda *= 10;
        continue;
      }
      const q = p.slice();
      for (let j = 0; j < n; j++) {
        const pi = idx[j] as number;
        q[pi] = (q[pi] as number) + (delta[j] as number);
      }
      const rq = residuals(q, weights);
      const cq = cost(rq);
      if (cq < c) {
        // Fold the rotation increment into R0.
        const { pose } = build(q);
        R0 = pose.R;
        q[0] = 0;
        q[1] = 0;
        q[2] = 0;
        const small = Math.abs(c - cq) < 1e-10 * (1 + c);
        p = q;
        lambda = Math.max(1e-9, lambda / 3);
        improved = true;
        updateWeights(p);
        r = residuals(p, weights);
        c = cost(r);
        if (small) it = maxIt;
        break;
      }
      lambda *= 8;
    }
    if (!improved) break;
  }
  const { K, pose } = build(p);
  const errors = reprojectionErrors(K, pose, obs);
  return { pose, intrinsics: K, rms: rmsOf(errors), errors, iterations: it };
}
