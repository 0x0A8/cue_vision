/**
 * Camera calibration from the four rail markers (SPEC §6.2.2-6.2.5, §5.1 mistake detection).
 *
 * 1. Initial intrinsics from the image size and the lens HFOV (k1 from the prior).
 * 2. Plane homography from the marker centres (4 markers) or an affine fit (3 markers), on
 *    undistorted normalised coordinates.
 * 3. Per-marker 90° rotation: the quarter turn whose corners best match under that map.
 * 4. Homography from all corners → planar pose (z = h_m), then Levenberg-Marquardt over
 *    pose + f + k1 with priors.
 * 5. Mistakes: if the fit is bad or the camera ends up below the table, every assignment of
 *    detected ids to layout slots is tried (swapped cards); if one card still does not fit,
 *    leave-one-out finds it and reports how far along the rail it sits (misplaced card).
 *
 * Pure TS (no OpenCV), so it runs in unit tests and in the worker alike.
 */
import {
  MARKER_IDS,
  markerCentre,
  markerCorners3D,
  type MarkerId,
  type MarkerLayout,
} from '../../engine/table/markers.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import {
  cameraCentre,
  intrinsicsFromHfov,
  pixelToNormalized,
  pixelToPlane,
  tiltFromVertical,
  type Intrinsics,
  type Pose,
} from '../rectify/cameraModel.ts';
import {
  affineFit,
  applyH,
  similarityFit,
  homographyDLT,
  poseFromPlaneHomography,
  quadCentre,
  type P2,
} from './planar.ts';
import { refineCamera, rmsOf, type Observation } from './refine.ts';
import type { CalibIssue, CalibrationSolve, MarkerDetection, MarkerFit } from './types.ts';

export interface SolveInput {
  readonly detections: readonly MarkerDetection[];
  readonly width: number;
  readonly height: number;
  /** Horizontal field of view of the lens, degrees (per-lens default, user editable). */
  readonly hfovDeg: number;
  readonly table: TableSpec;
  readonly layout: MarkerLayout;
  /** Prior mean of k1 (default 0). */
  readonly k1Prior?: number;
  /** Prior sigma of f relative to the HFOV value (default 0.15). */
  readonly fSigmaRel?: number;
  /** Prior sigma of k1 (default 0.1). */
  readonly k1Sigma?: number;
  /** Refine f and k1 (default true). False keeps the initial intrinsics. */
  readonly refineIntrinsics?: boolean;
}

/** RMS (px) under which a fit is accepted without searching for swapped cards. */
const ACCEPT_RMS = 2.0;
/** RMS (px) under which a candidate explanation (swap / misplaced card) is believed. */
const EXPLAIN_RMS = 1.5;
/** A solution is unusable above this RMS. */
const FAIL_RMS = 6;

interface Fit {
  readonly pose: Pose;
  readonly K: Intrinsics;
  readonly rms: number;
  readonly markers: MarkerFit[];
  readonly obs: Observation[];
  readonly below: boolean;
}

/** Image centre of the marker's square (intersection of the corner diagonals), in pixels. */
export function detectionCentre(d: MarkerDetection): P2 {
  return quadCentre([
    { x: d.corners[0].u, y: d.corners[0].v },
    { x: d.corners[1].u, y: d.corners[1].v },
    { x: d.corners[2].u, y: d.corners[2].v },
    { x: d.corners[3].u, y: d.corners[3].v },
  ]);
}

function normalized(K: Intrinsics, u: number, v: number): P2 | null {
  return pixelToNormalized(K, u, v);
}

/** Steps 2-4 for one id → slot assignment. Null when the geometry is degenerate. */
function fitAssignment(
  dets: readonly MarkerDetection[],
  slots: readonly MarkerId[],
  K0: Intrinsics,
  input: SolveInput,
  full: boolean,
): Fit | null {
  const { table, layout } = input;
  const hm = layout.railTopHeight;
  const norm: P2[][] = [];
  const centresImg: P2[] = [];
  const centresPlane: P2[] = [];
  for (let i = 0; i < dets.length; i++) {
    const d = dets[i] as MarkerDetection;
    const ns = d.corners.map((c) => normalized(K0, c.u, c.v));
    if (ns.some((n) => n === null)) return null;
    const q = ns as P2[];
    norm.push(q);
    centresImg.push(quadCentre([q[0] as P2, q[1] as P2, q[2] as P2, q[3] as P2]));
    centresPlane.push(markerCentre(table, layout, slots[i] as MarkerId));
  }
  const Hc =
    dets.length >= 4
      ? homographyDLT(centresPlane, centresImg)
      : dets.length === 3
        ? affineFit(centresPlane, centresImg)
        : similarityFit(centresPlane, centresImg);
  if (!Hc) return null;
  const ks: number[] = [];
  const src: P2[] = [];
  const dst: P2[] = [];
  const obs: Observation[] = [];
  for (let i = 0; i < dets.length; i++) {
    const slot = slots[i] as MarkerId;
    let bestK = 0;
    let bestE = Infinity;
    for (let k = 0; k < 4; k++) {
      const cs = markerCorners3D(table, layout, slot, k);
      let e = 0;
      for (let j = 0; j < 4; j++) {
        const p = applyH(Hc, { x: cs[j]?.x ?? 0, y: cs[j]?.y ?? 0 });
        const o = norm[i]?.[j] as P2;
        e += (p.x - o.x) ** 2 + (p.y - o.y) ** 2;
      }
      if (e < bestE) {
        bestE = e;
        bestK = k;
      }
    }
    ks.push(bestK);
    const cs = markerCorners3D(table, layout, slot, bestK);
    const d = dets[i] as MarkerDetection;
    const weight = cornerWeight(d);
    for (let j = 0; j < 4; j++) {
      const X = cs[j];
      const o = norm[i]?.[j];
      if (!X || !o) return null;
      src.push({ x: X.x, y: X.y });
      dst.push(o);
      obs.push({ X, u: d.corners[j]?.u ?? 0, v: d.corners[j]?.v ?? 0, weight });
    }
  }
  const H = homographyDLT(src, dst);
  if (!H) return null;
  const pose0 = poseFromPlaneHomography(H, hm);
  if (!pose0) return null;
  // f and k1 are refined only from all four markers (barely observable otherwise): with fewer,
  // the lens prior is kept.
  const refineIntr = full && input.refineIntrinsics !== false;
  const res = refineCamera(K0, pose0, obs, {
    refineFocal: refineIntr && dets.length >= 4,
    refineK1: refineIntr && dets.length >= 4,
    k1Prior: input.k1Prior ?? 0,
    fSigmaRel: input.fSigmaRel ?? 0.15,
    k1Sigma: input.k1Sigma ?? 0.1,
    maxIterations: full ? 80 : 15,
  });
  const markers: MarkerFit[] = dets.map((d, i) => ({
    id: d.id,
    slot: slots[i] as MarkerId,
    k: ks[i] as number,
    rms: rmsOf(res.errors.slice(4 * i, 4 * i + 4)),
  }));
  const C = cameraCentre(res.pose);
  return { pose: res.pose, K: res.intrinsics, rms: res.rms, markers, obs, below: C.z < hm + 50 };
}

function permutations<T>(items: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  const out: T[][] = [];
  items.forEach((it, i) => {
    const rest = items.filter((_, j) => j !== i);
    for (const p of permutations(rest, k - 1)) out.push([it, ...p]);
  });
  return out;
}

function solved(fit: Fit, issues: CalibIssue[]): CalibrationSolve {
  return {
    ok: true,
    intrinsics: fit.K,
    pose: fit.pose,
    rms: fit.rms,
    markers: fit.markers,
    cameraCentre: cameraCentre(fit.pose),
    tiltDeg: (tiltFromVertical(fit.pose) * 180) / Math.PI,
    issues,
  };
}

const RAIL_NAME: Readonly<Record<MarkerId, string>> = {
  0: 'left rail, head end',
  1: 'left rail, foot end',
  2: 'right rail, foot end',
  3: 'right rail, head end',
};

export function solveCalibration(input: SolveInput): CalibrationSolve {
  const issues: CalibIssue[] = [];
  // One detection per id in 0..3 (the largest if duplicated).
  const byId = new Map<number, MarkerDetection>();
  for (const d of input.detections) {
    if (!MARKER_IDS.includes(d.id as MarkerId)) continue;
    const prev = byId.get(d.id);
    if (!prev || quadArea(d) > quadArea(prev)) byId.set(d.id, d);
  }
  const dets = [...byId.values()].sort((a, b) => a.id - b.id);
  const missing = MARKER_IDS.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    issues.push({
      kind: 'missing',
      ids: missing,
      message: `Marker${missing.length > 1 ? 's' : ''} ${missing.join(', ')} not found.`,
    });
  }
  if (dets.length < 2) return { ok: false, issues };

  const K0: Intrinsics = { ...intrinsicsFromHfov(input.width, input.height, input.hfovDeg), k1: input.k1Prior ?? 0 };
  const idSlots = dets.map((d) => d.id as MarkerId);
  const direct = fitAssignment(dets, idSlots, K0, input, true);
  if (direct && !direct.below && direct.rms <= ACCEPT_RMS) return solved(direct, issues);

  // Swapped cards: try every assignment of the detected ids to slots (quick fits).
  let best: { fit: Fit; slots: MarkerId[] } | null = null;
  for (const perm of permutations(MARKER_IDS, dets.length)) {
    const f = fitAssignment(dets, perm, K0, input, false);
    if (!f || f.below) continue;
    if (!best || f.rms < best.fit.rms) best = { fit: f, slots: perm };
  }
  if (best && best.fit.rms <= EXPLAIN_RMS * 1.5) {
    const full = fitAssignment(dets, best.slots, K0, input, true);
    const isIdentity = best.slots.every((s, i) => s === idSlots[i]);
    if (full && !full.below && full.rms <= EXPLAIN_RMS) {
      if (!isIdentity) {
        const moves = dets
          .map((d, i) => ({ id: d.id, slot: best.slots[i] as MarkerId }))
          .filter((m) => m.id !== m.slot);
        issues.push({
          kind: 'swapped',
          moves,
          message: `Markers look swapped: ${moves
            .map((m) => `marker ${m.id} is on the ${RAIL_NAME[m.slot]} (spot of marker ${m.slot})`)
            .join('; ')}. Calibrated anyway; swap them back for next time.`,
        });
      }
      return solved(full, issues);
    }
  }

  // One misplaced card: leave each marker out (needs 4 detections).
  if (dets.length === 4) {
    let bestOut: { fit: Fit; out: number } | null = null;
    for (let i = 0; i < 4; i++) {
      const sub = dets.filter((_, j) => j !== i);
      const f = fitAssignment(sub, sub.map((d) => d.id as MarkerId), K0, input, true);
      if (!f || f.below) continue;
      if (!bestOut || f.rms < bestOut.fit.rms) bestOut = { fit: f, out: i };
    }
    if (bestOut && bestOut.fit.rms <= EXPLAIN_RMS) {
      const d = dets[bestOut.out] as MarkerDetection;
      issues.push(misplacedIssue(d, bestOut.fit, input));
      return solved(bestOut.fit, issues);
    }
  }

  if (direct?.below || (best === null && direct !== null)) {
    issues.push({
      kind: 'cameraBelowTable',
      message: 'The markers do not fit any camera above the table. Check that each card sits on its own spot (see the card labels).',
    });
  }
  const fallback = direct && !direct.below ? direct : null;
  if (fallback && fallback.rms <= FAIL_RMS) {
    issues.push({
      kind: 'highResidual',
      rms: fallback.rms,
      message: `Markers fit poorly (${fallback.rms.toFixed(1)} px). Check that the cards lie flat with their tips on the first diamonds.`,
    });
    return solved(fallback, issues);
  }
  issues.push({
    kind: 'highResidual',
    rms: fallback?.rms ?? Number.POSITIVE_INFINITY,
    message: 'Could not calibrate from these markers. Check the card positions and the lens setting.',
  });
  return { ok: false, issues };
}

/**
 * Confidence of a marker's corners from its smallest image side: corner noise grows quickly
 * once a cell is under ~3 px (far, foreshortened markers in angled views).
 */
export function cornerWeight(d: MarkerDetection): number {
  let minSide = Infinity;
  for (let i = 0; i < 4; i++) {
    const p = d.corners[i] as { u: number; v: number };
    const q = d.corners[(i + 1) % 4] as { u: number; v: number };
    minSide = Math.min(minSide, Math.hypot(p.u - q.u, p.v - q.v));
  }
  return Math.min(1, (minSide / 20) ** 2);
}

function quadArea(d: MarkerDetection): number {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = d.corners[i] as { u: number; v: number };
    const q = d.corners[(i + 1) % 4] as { u: number; v: number };
    a += p.u * q.v - q.u * p.v;
  }
  return Math.abs(a) / 2;
}

function misplacedIssue(d: MarkerDetection, fit: Fit, input: SolveInput): CalibIssue {
  const c = detectionCentre(d);
  const hm = input.layout.railTopHeight;
  const actual = pixelToPlane(fit.K, fit.pose, c.x, c.y, hm);
  const id = d.id as MarkerId;
  const expected = markerCentre(input.table, input.layout, id);
  const off = actual ? { x: actual.x - expected.x, y: actual.y - expected.y } : { x: 0, y: 0 };
  const diamond = input.table.length / 8;
  const towardsCorner = Math.sign(expected.x || 1) * off.x;
  const diamonds = Math.round((towardsCorner / diamond) * 2) / 2;
  let message: string;
  if (Math.abs(diamonds) >= 0.5) {
    const n = Math.abs(diamonds);
    const amount = n === 0.5 ? 'half a diamond' : n === 1 ? 'one diamond' : `${n} diamonds`;
    message = `Marker ${id} looks ${amount} too far along the rail ${diamonds > 0 ? 'towards the corner pocket' : 'towards the side pocket'}. Put its tip on the first diamond from the corner.`;
  } else {
    message = `Marker ${id} is about ${Math.round(Math.hypot(off.x, off.y))} mm from its spot. Put its tip on the first diamond from the corner, card pointing to the corner pocket.`;
  }
  return { kind: 'misplaced', id, diamondsAlongRail: diamonds, offsetMm: off, message };
}
