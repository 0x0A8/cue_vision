/** Calibrate-screen health checklist (SPEC §6.2.6). Pure functions. */
import { computePockets } from '../../engine/table/pockets.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import { planeScaleAt, project, v3, type Intrinsics, type Pose } from '../rectify/cameraModel.ts';
import type { CalibrationSolve, HealthItem, HealthStatus, RgbaImage } from './types.ts';

export interface HealthInput {
  readonly solve: CalibrationSolve | null;
  /** Markers 0-3 found in the latest frame(s). */
  readonly markersFound: number;
  readonly table: TableSpec;
  /** Corner jitter over recent frames, px (null if fewer than 2 frames). */
  readonly jitterPx: number | null;
  /** Cloth brightness spread from `clothValueSpread` (null if not measured). */
  readonly clothSpread: number | null;
}

export const HEALTH_THRESHOLDS = {
  rmsPass: 1.5,
  rmsWarn: 3,
  coveragePass: 0.45,
  coverageWarn: 0.3,
  overheadTiltDeg: 15,
  maxTiltDeg: 70,
  lightingPass: 0.35,
  lightingWarn: 0.6,
  jitterPass: 0.5,
  jitterWarn: 1.5,
} as const;

function grade(v: number, pass: number, warn: number): HealthStatus {
  return v < pass ? 'pass' : v < warn ? 'warn' : 'fail';
}

/** Sample points over the playing surface (z = c), inset by `inset` mm. */
export function tableGrid(table: TableSpec, nx: number, ny: number, inset = 0): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const hx = table.length / 2 - inset;
  const hy = table.width / 2 - inset;
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) pts.push({ x: -hx + (2 * hx * i) / nx, y: -hy + (2 * hy * j) / ny });
  }
  return pts;
}

/** Fraction of the playing surface outline (plus pocket mouths) that projects inside the image. */
export function surfaceInFrame(K: Intrinsics, pose: Pose, table: TableSpec): number {
  const pts: { x: number; y: number }[] = [];
  const hx = table.length / 2;
  const hy = table.width / 2;
  for (let i = 0; i <= 16; i++) {
    const x = -hx + (2 * hx * i) / 16;
    pts.push({ x, y: hy }, { x, y: -hy });
  }
  for (let j = 0; j <= 8; j++) {
    const y = -hy + (2 * hy * j) / 8;
    pts.push({ x: hx, y }, { x: -hx, y });
  }
  for (const p of computePockets(table)) pts.push(p.jaws[0], p.jaws[1]);
  let inside = 0;
  for (const p of pts) {
    const q = project(K, pose, v3(p.x, p.y, 0));
    if (q && q.u >= 0 && q.v >= 0 && q.u <= K.width - 1 && q.v <= K.height - 1) inside++;
  }
  return inside / pts.length;
}

/** Smallest image scale (px/mm) over the playing surface on the ball-centre plane. */
export function minCoverage(K: Intrinsics, pose: Pose, table: TableSpec): number {
  let min = Infinity;
  for (const p of tableGrid(table, 8, 4)) {
    const s = planeScaleAt(K, pose, p.x, p.y, table.ballRadius);
    if (s === null) return 0;
    min = Math.min(min, s);
  }
  return min;
}

/**
 * Cloth brightness spread: (p90 − p10) / p50 of HSV value over a grid on the cloth.
 * Percentiles ignore the balls; a large spread means strong lighting gradients or glare.
 */
export function clothValueSpread(img: RgbaImage, K: Intrinsics, pose: Pose, table: TableSpec): number | null {
  const vals: number[] = [];
  for (const p of tableGrid(table, 24, 12, 80)) {
    const q = project(K, pose, v3(p.x, p.y, 0));
    if (!q) continue;
    const u = Math.round(q.u);
    const v = Math.round(q.v);
    if (u < 0 || v < 0 || u >= img.width || v >= img.height) continue;
    const i = (v * img.width + u) * 4;
    vals.push(Math.max(img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0));
  }
  if (vals.length < 20) return null;
  vals.sort((a, b) => a - b);
  const at = (f: number): number => vals[Math.min(vals.length - 1, Math.floor(f * vals.length))] ?? 0;
  const mid = at(0.5);
  return mid > 0 ? (at(0.9) - at(0.1)) / mid : null;
}

export function healthChecklist(input: HealthInput): HealthItem[] {
  const T = HEALTH_THRESHOLDS;
  const s = input.solve && input.solve.ok ? input.solve : null;
  const items: HealthItem[] = [];
  const n = input.markersFound;
  items.push({
    id: 'markers',
    status: n >= 4 ? 'pass' : n === 3 ? 'warn' : 'fail',
    value: n,
    detail: n >= 4 ? '4/4 markers found' : `${n}/4 markers found${n === 3 ? ' (calibrating from 3)' : ''}`,
  });
  if (!s) {
    for (const id of ['rms', 'surfaceInFrame', 'coverage', 'tilt'] as const) {
      items.push({ id, status: 'unknown', value: null, detail: 'Needs a calibration' });
    }
  } else {
    items.push({
      id: 'rms',
      status: grade(s.rms, T.rmsPass, T.rmsWarn),
      value: s.rms,
      detail: `Marker fit error ${s.rms.toFixed(2)} px (< ${T.rmsPass} px is good)`,
    });
    const inFrame = surfaceInFrame(s.intrinsics, s.pose, input.table);
    items.push({
      id: 'surfaceInFrame',
      status: inFrame >= 1 ? 'pass' : inFrame >= 0.95 ? 'warn' : 'fail',
      value: inFrame,
      detail: inFrame >= 1 ? 'Whole playing surface in view' : 'Part of the table is outside the picture: move or zoom out',
    });
    const cov = minCoverage(s.intrinsics, s.pose, input.table);
    items.push({
      id: 'coverage',
      status: cov >= T.coveragePass ? 'pass' : cov >= T.coverageWarn ? 'warn' : 'fail',
      value: cov,
      detail:
        cov >= T.coveragePass
          ? `${cov.toFixed(2)} px/mm at the far end`
          : `Only ${cov.toFixed(2)} px/mm at the far end: move closer or use a higher resolution`,
    });
    const tilt = s.tiltDeg;
    items.push({
      id: 'tilt',
      status: tilt < T.overheadTiltDeg ? 'pass' : tilt < T.maxTiltDeg ? 'warn' : 'fail',
      value: tilt,
      detail:
        tilt < T.overheadTiltDeg
          ? `Overhead view (${tilt.toFixed(0)}° from vertical)`
          : tilt < T.maxTiltDeg
            ? `Angled view (${tilt.toFixed(0)}° from vertical): far-end accuracy is lower`
            : `Too flat (${tilt.toFixed(0)}° from vertical): raise the camera`,
    });
  }
  const ls = input.clothSpread;
  items.push(
    ls === null
      ? { id: 'lighting', status: 'unknown', value: null, detail: 'Lighting not measured yet' }
      : {
          id: 'lighting',
          status: grade(ls, T.lightingPass, T.lightingWarn),
          value: ls,
          detail: ls < T.lightingPass ? 'Even lighting' : 'Uneven lighting or glare on the cloth',
        },
  );
  const j = input.jitterPx;
  items.push(
    j === null
      ? { id: 'stability', status: 'unknown', value: null, detail: 'Hold still for a moment' }
      : {
          id: 'stability',
          status: grade(j, T.jitterPass, T.jitterWarn),
          value: j,
          detail: j < T.jitterPass ? 'Camera steady' : `Camera moving (${j.toFixed(1)} px jitter)`,
        },
  );
  return items;
}
