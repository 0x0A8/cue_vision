/**
 * Rest-snapshot ball detection + identification (SPEC §6.5, §6.6).
 *
 * Public API (used by the live loop at each rest snapshot):
 *
 * - `createDetectorState()` / `disposeDetectorState(state)`: mutable cross-snapshot state
 *   (cached 0.5 px/mm rectifier and detection mask per calibration, cloth background model with
 *   EMA, session white reference, per-session colour prototypes, last occluder mask). Dispose
 *   frees the OpenCV maps.
 * - `detectSnapshot(frame, ctx)`: full camera frame (e.g. the median of the last 3) →
 *   `SnapshotResult` (balls in table mm with silhouette bias removed, IDs + confidences, camera
 *   pixel of each centre, occluded flag, re-rack flag, timing).
 * - `occlusionTest(frame, ctx)`: cheap occluder check (rectify + foreground + components, no
 *   circle fitting or ID), for deciding whether a rest frame is worth a snapshot. Needs the
 *   background from at least one `detectSnapshot` (builds it otherwise).
 * - `occluderAt(state, x, y)`: whether table point (x, y) mm lay under the (dilated) occluder
 *   mask of the last snapshot.
 */
import type { BallId, BallObs, TableState } from '../../engine/types.ts';
import { ALL_BALL_IDS } from '../../engine/types.ts';
import type { RgbaImage, StoredCalibration } from '../calib/types.ts';
import type { CvMat, CvModule } from '../cv/types.ts';
import type { BallDetection, SnapshotResult } from '../live/types.ts';
import { assignIds, isRerack } from '../identify/assign.ts';
import { luminance, SRGB_TO_LINEAR } from '../identify/colour.ts';
import {
  computeFeatures,
  estimateWhite,
  sampleBall,
  type BallFeatures,
  type BallSamples,
  type WhiteRef,
} from '../identify/features.ts';
import { COLOUR_GROUPS, ID_MODEL, idLogLikelihoods, type ColourGroup, type ColourModel, type IdModel } from '../identify/model.ts';
import {
  project,
  v3Cross,
  v3Norm,
  v3Sub,
  cameraCentre,
  type Intrinsics,
  type Pixel,
  type Pose,
  type Vec3,
} from '../rectify/cameraModel.ts';
import { sampleSilhouette, type SilhouetteGrid } from '../rectify/silhouette.ts';
import { clothBrightness, initBackground, updateBackground, type BackgroundModel } from './background.ts';
import { analyzeBlobs, footprintAt, type Candidate } from './blobs.ts';
import { computeForeground, FG_THRESHOLD } from './foreground.ts';
import { calibrationKey, createDetectGeometry, deleteDetectGeometry, toMm, toPx, type DetectGeometry } from './geometry.ts';

export interface DetectorState {
  geo: DetectGeometry | null;
  bg: BackgroundModel | null;
  score: Float32Array | null;
  /** Session white reference (illumination-normalised linear RGB of white ball material). */
  white: WhiteRef | null;
  /** Colour prototypes adapted from confidently identified balls (EMA). */
  colour: Record<ColourGroup, ColourModel> | null;
  occluderMask: Uint8Array | null;
  snapshots: number;
}

export interface SnapshotContext {
  readonly cv: CvModule;
  readonly calibration: StoredCalibration;
  readonly silhouette: SilhouetteGrid;
  /** Previous rest state (temporal ID prior). */
  readonly prior: TableState | null;
  /** Pocketed balls: excluded from assignment (ignored on a re-rack). */
  readonly offTable: readonly BallId[];
  readonly state: DetectorState;
}

/** Per-detection diagnostics (features), for tests and the fit script. */
export interface SnapshotDiagnostics {
  readonly features: readonly BallFeatures[];
  readonly logLik: readonly Float64Array[];
  readonly white: WhiteRef | null;
  readonly timings: { readonly detectMs: number; readonly idMs: number };
}

export function createDetectorState(): DetectorState {
  return { geo: null, bg: null, score: null, white: null, colour: null, occluderMask: null, snapshots: 0 };
}

export function disposeDetectorState(state: DetectorState): void {
  if (state.geo) deleteDetectGeometry(state.geo);
  state.geo = null;
  state.bg = null;
  state.score = null;
  state.occluderMask = null;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function ensureGeometry(ctx: SnapshotContext): DetectGeometry {
  const st = ctx.state;
  const key = calibrationKey(ctx.calibration);
  if (st.geo?.key !== key) {
    if (st.geo) deleteDetectGeometry(st.geo);
    st.geo = createDetectGeometry(ctx.cv, ctx.calibration);
    st.bg = null;
    st.score = null;
    st.occluderMask = null;
  }
  return st.geo;
}

function rectifyFrame(cv: CvModule, geo: DetectGeometry, frame: RgbaImage): Uint8Array {
  const src = cv.matFromImageData(frame);
  const dst: CvMat = new cv.Mat();
  try {
    geo.rectifier.rectify(src, dst);
    return dst.data.slice(0, geo.width * geo.height * 4);
  } finally {
    src.delete();
    dst.delete();
  }
}

function ensureBackground(ctx: SnapshotContext, geo: DetectGeometry, rgba: Uint8Array): BackgroundModel {
  const st = ctx.state;
  if (st.bg) {
    const s = clothBrightness(rgba, st.bg, geo);
    const ratio = st.bg.meanS > 0 ? s / st.bg.meanS : 0;
    if (ratio > 0.8 && ratio < 1.25) return st.bg;
  }
  st.bg = initBackground(ctx.cv, rgba, geo);
  return st.bg;
}

/** Apparent radius (px) of a ball at X: project offsets perpendicular to the viewing ray. */
function apparentRadius(K: Intrinsics, pose: Pose, X: Vec3, R: number, c: Pixel): number {
  const C = cameraCentre(pose);
  const ray = v3Norm(v3Sub(X, C));
  const up = Math.abs(ray.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
  const e1 = v3Norm(v3Cross(ray, up));
  const e2 = v3Cross(ray, e1);
  let sum = 0;
  let n = 0;
  for (const e of [e1, e2]) {
    for (const sgn of [1, -1]) {
      const p = project(K, pose, { x: X.x + sgn * R * e.x, y: X.y + sgn * R * e.y, z: X.z + sgn * R * e.z });
      if (p) {
        sum += Math.hypot(p.u - c.u, p.v - c.v);
        n++;
      }
    }
  }
  return n > 0 ? sum / n : 0;
}

interface Located {
  readonly cand: Candidate;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly px: Pixel | null;
  readonly rPx: number;
  readonly illum: number;
}

function sessionModel(st: DetectorState): IdModel {
  return st.colour ? { ...ID_MODEL, colour: st.colour } : ID_MODEL;
}

/** EMA of colour prototypes from confidently identified balls, bounded around the fit. */
function adaptColour(st: DetectorState, group: ColourGroup, f: BallFeatures): void {
  const base = ID_MODEL.colour[group];
  st.colour ??= { ...ID_MODEL.colour };
  const cur = st.colour[group];
  const k = 0.15;
  const dh = Math.atan2(Math.sin(f.hue - cur.hue), Math.cos(f.hue - cur.hue));
  const clamp = (v: number, c: number, w: number): number => Math.min(c + w, Math.max(c - w, v));
  const hue = base.hue + clamp(Math.atan2(Math.sin(cur.hue + k * dh - base.hue), Math.cos(cur.hue + k * dh - base.hue)), 0, 0.25);
  st.colour[group] = {
    ...cur,
    hue,
    lMean: clamp(cur.lMean + k * (f.lightness - cur.lMean), base.lMean, 10),
    cMean: clamp(cur.cMean + k * (f.chroma - cur.cMean), base.cMean, 12),
  };
}

export function detectSnapshot(frame: RgbaImage, ctx: SnapshotContext): SnapshotResult {
  return detectSnapshotWithDiagnostics(frame, ctx).result;
}

/** `detectSnapshot` plus per-detection features (tests, the model fit script). */
export function detectSnapshotWithDiagnostics(
  frame: RgbaImage,
  ctx: SnapshotContext,
): { result: SnapshotResult; diagnostics: SnapshotDiagnostics } {
  const t0 = now();
  const { cv, calibration: cal, state: st } = ctx;
  const geo = ensureGeometry(ctx);
  const rgba = rectifyFrame(cv, geo, frame);
  const bg = ensureBackground(ctx, geo, rgba);
  const fg = computeForeground(cv, rgba, bg, geo, st.score ?? undefined);
  st.score = fg.score;
  let grey: CvMat | null = null;
  let located: Located[];
  let occluded: boolean;
  let occMask: Uint8Array | null;
  try {
    const blobs = analyzeBlobs({
      cv,
      geo,
      grid: ctx.silhouette,
      bin: fg.bin,
      img: { width: geo.width, height: geo.height, rgba, bg: bg.rgb, mask: geo.mask },
      grey: () => {
        if (!grey) {
          const m = cv.matFromArray(geo.height, geo.width, cv.CV_8UC4, rgba);
          grey = new cv.Mat();
          try {
            cv.cvtColor(m, grey, cv.COLOR_RGBA2GRAY);
          } finally {
            m.delete();
          }
        }
        return grey;
      },
    });
    occluded = blobs.occluded;
    occMask = blobs.occluderMask;
    const R = cal.tableSpec.ballRadius;
    const W = geo.width;
    located = blobs.candidates.map((c) => {
      const e = toMm(geo, c.u, c.v);
      const bias = sampleSilhouette(ctx.silhouette, e.x, e.y);
      const x = e.x - bias.dx;
      const y = e.y - bias.dy;
      const X = { x, y, z: R };
      const px = project(cal.intrinsics, cal.pose, X);
      const pIn = px && px.u >= 0 && px.v >= 0 && px.u <= cal.intrinsics.width - 1 && px.v <= cal.intrinsics.height - 1 ? px : null;
      const rPx = pIn ? apparentRadius(cal.intrinsics, cal.pose, X, R, pIn) : 0;
      const i = Math.round(c.v) * W + Math.round(c.u);
      const lin = (k: number): number => SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(bg.rgb[i * 3 + k] as number)))] as number;
      return { cand: c, x, y, r: R * c.radiusRatio, px: pIn, rPx, illum: luminance(lin(0), lin(1), lin(2)) };
    });
  } finally {
    fg.bin.delete();
    (grey as CvMat | null)?.delete();
  }
  const t1 = now();

  // --- Identification -------------------------------------------------------------------
  const samples: (BallSamples | null)[] = located.map((l) =>
    l.px && l.rPx >= 1.5 ? sampleBall(frame, l.px.u, l.px.v, l.rPx, l.illum) : null,
  );
  const pooled = samples.filter((s): s is BallSamples => s !== null);
  const whiteNow = estimateWhite(pooled);
  const white: WhiteRef = st.white ?? whiteNow ?? [1, 1, 1];
  const model = sessionModel(st);
  const features = samples.map((s) => (s ? computeFeatures(s, white, model.thresholds) : null));
  const uniform = new Float64Array(16);
  const logLik = features.map((f) => (f ? idLogLikelihoods(f, model) : uniform));
  const rerack = isRerack(ctx.prior, located.length);
  const prior = rerack ? null : ctx.prior;
  const off = new Set(rerack ? [] : ctx.offTable);
  const available = ALL_BALL_IDS.filter((id) => !off.has(id));
  const asg = assignIds(
    { logLik, positions: located.map((l) => ({ x: l.x, y: l.y })), available, prior },
    { unknownCost: model.unknownCost, confidenceKappa: model.confidenceKappa, lambdaDistance: model.lambdaDistance },
  );
  // Session adaptation: white reference from a confident cue ball, colour prototypes.
  located.forEach((_, d) => {
    const id = asg.ids[d];
    const conf = asg.confidence[d] ?? 0;
    const s = samples[d];
    const f = features[d];
    if (id === undefined || id === null || !s || !f || conf < 0.9) return;
    if (id === 0) {
      const w = estimateWhite([s]);
      if (w) st.white = st.white ? [0.5 * (st.white[0] + w[0]), 0.5 * (st.white[1] + w[1]), 0.5 * (st.white[2] + w[2])] : w;
    } else if (id !== 8) {
      const g = COLOUR_GROUPS[(id <= 8 ? id : id - 8) - 1];
      if (g) adaptColour(st, g, f);
    }
  });
  if (!st.white && whiteNow) st.white = whiteNow;

  // --- Background EMA on clean cloth pixels ------------------------------------------------
  if (!occluded || occMask) updateCloth(geo, bg, rgba, fg.score, located, occMask, ctx.silhouette);
  st.occluderMask = occMask;
  st.snapshots++;
  const t2 = now();

  const balls: BallDetection[] = located.map((l, d) => ({
    x: l.x,
    y: l.y,
    r: l.r,
    id: asg.ids[d] ?? null,
    confidence: asg.ids[d] === null ? 0 : (asg.confidence[d] ?? 0),
    px: l.px,
  }));
  const table: TableState = {
    balls: balls
      .filter((b): b is BallDetection & { id: BallId } => b.id !== null)
      .map((b): BallObs => ({ id: b.id, x: b.x, y: b.y, confidence: b.confidence })),
  };
  return {
    result: { balls, table, occluded, rerack, ms: t2 - t0 },
    diagnostics: {
      features: features.map((f) => f ?? EMPTY_FEATURES),
      logLik,
      white,
      timings: { detectMs: t1 - t0, idMs: t2 - t1 },
    },
  };
}

const EMPTY_FEATURES: BallFeatures = {
  fWhite: 0,
  fBlack: 0,
  fColored: 0,
  fColoredAnnulus: 0,
  fWhiteAnnulus: 0,
  hue: 0,
  hueR: 0,
  chroma: 0,
  lightness: 0,
  nColored: 0,
  n: 0,
};

function updateCloth(
  geo: DetectGeometry,
  bg: BackgroundModel,
  rgba: Uint8Array,
  score: Float32Array,
  located: readonly Located[],
  occ: Uint8Array | null,
  grid: SilhouetteGrid,
): void {
  const W = geo.width;
  const cloth = new Uint8Array(W * geo.height);
  for (let v = geo.v0; v < geo.v1; v++) {
    for (let u = geo.u0; u < geo.u1; u++) {
      const i = v * W + u;
      if (geo.mask[i] && (score[i] as number) < FG_THRESHOLD / 2 && !(occ && occ[i])) cloth[i] = 1;
    }
  }
  // Keep clear of the balls (rims and contact shadows).
  for (const l of located) {
    const c = toPx(geo, l.x, l.y);
    const fp = footprintAt(geo, grid, c.u, c.v);
    const r = Math.ceil(fp.a * 1.5) + 2;
    for (let dv = -r; dv <= r; dv++) {
      for (let du = -r; du <= r; du++) {
        if (du * du + dv * dv > r * r) continue;
        const u = Math.round(l.cand.u) + du;
        const v = Math.round(l.cand.v) + dv;
        if (u >= 0 && v >= 0 && u < W && v < geo.height) cloth[v * W + u] = 0;
      }
    }
  }
  updateBackground(bg, rgba, cloth, geo);
}

/** Cheap occluder check (no circle fitting, no ID). */
export function occlusionTest(frame: RgbaImage, ctx: SnapshotContext): { occluded: boolean; ms: number } {
  const t0 = now();
  const { cv, state: st } = ctx;
  const geo = ensureGeometry(ctx);
  const rgba = rectifyFrame(cv, geo, frame);
  const bg = st.bg ?? ensureBackground(ctx, geo, rgba);
  const fg = computeForeground(cv, rgba, bg, geo, st.score ?? undefined);
  st.score = fg.score;
  const labels = new cv.Mat();
  const stats = new cv.Mat();
  const cents = new cv.Mat();
  let occluded = false;
  try {
    const n = cv.connectedComponentsWithStats(fg.bin, labels, stats, cents, 8, cv.CV_32S);
    const s = stats.data32S;
    const ce = cents.data64F;
    const D = 2 * geo.table.ballRadius * geo.g.pxPerMm;
    for (let id = 1; id < n && !occluded; id++) {
      const w = s[id * 5 + 2] as number;
      const h = s[id * 5 + 3] as number;
      const area = s[id * 5 + 4] as number;
      const fp = footprintAt(geo, ctx.silhouette, ce[id * 2] as number, ce[id * 2 + 1] as number);
      const A1 = Math.PI * fp.a * fp.b;
      const long = Math.max(w, h);
      // Big blobs or long thin ones (a cue): a line of frozen balls fills its box, a cue does not.
      if (area > 8 * A1 || (long > 3 * D && area < 0.35 * long * Math.min(w, h) && area > 1.5 * A1)) occluded = true;
    }
  } finally {
    fg.bin.delete();
    labels.delete();
    stats.delete();
    cents.delete();
  }
  return { occluded, ms: now() - t0 };
}

/** Whether table point (x, y) mm lay under the last snapshot's dilated occluder mask. */
export function occluderAt(state: DetectorState, x: number, y: number): boolean {
  const geo = state.geo;
  const m = state.occluderMask;
  if (!geo || !m) return false;
  const p = toPx(geo, x, y);
  const u = Math.round(p.u);
  const v = Math.round(p.v);
  if (u < 0 || v < 0 || u >= geo.width || v >= geo.height) return false;
  return m[v * geo.width + u] === 1;
}
