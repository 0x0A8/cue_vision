/**
 * Re-verification and "camera bumped" detection (SPEC §6.3). Pure: given the stored
 * calibration and fresh marker detections, decide ok / moved (re-solve) / bumped.
 */
import { markerCorners3D, type MarkerId } from '../../engine/table/markers.ts';
import { hfovDeg } from '../rectify/cameraModel.ts';
import { reprojectionErrors, rmsOf, type Observation } from './refine.ts';
import { detectionCentre, solveCalibration } from './solve.ts';
import type { CalibrationSolve, MarkerDetection, StoredCalibration } from './types.ts';

export type VerifyStatus = 'ok' | 'moved' | 'bumped';

export interface VerificationResult {
  readonly status: VerifyStatus;
  /** Markers (of the stored ones) found in this frame. */
  readonly found: number;
  /** Corner reprojection RMS under the stored pose, px (null if none found). */
  readonly rmsPx: number | null;
  /** Largest marker-centre shift from the calibration frame, px. */
  readonly maxShiftPx: number | null;
  /** For 'moved': the re-solved camera (pose re-estimated, intrinsics kept). */
  readonly resolved: CalibrationSolve | null;
  readonly message: string;
}

export const VERIFY_THRESHOLDS = {
  /** Reprojection error that triggers a re-solve, px. */
  rmsPx: 3,
  /** Marker shift that triggers a re-solve, fraction of the frame width. */
  shiftFrac: 0.01,
  /** Markers needed to re-solve. */
  minMarkers: 3,
} as const;

export function verifyCalibration(
  stored: StoredCalibration,
  detections: readonly MarkerDetection[],
): VerificationResult {
  const K = stored.intrinsics;
  const obs: Observation[] = [];
  let maxShift = 0;
  let found = 0;
  for (const fit of stored.markers) {
    const d = detections.find((x) => x.id === fit.id);
    if (!d) continue;
    found++;
    const cs = markerCorners3D(stored.tableSpec, stored.markerLayout, fit.slot as MarkerId, fit.k);
    cs.forEach((X, j) => {
      const c = d.corners[j];
      if (c) obs.push({ X, u: c.u, v: c.v });
    });
    const ref = stored.referenceMarkers.find((r) => r.id === fit.id);
    if (ref) {
      const a = detectionCentre(ref);
      const b = detectionCentre(d);
      maxShift = Math.max(maxShift, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  if (found === 0) {
    return {
      status: 'bumped',
      found,
      rmsPx: null,
      maxShiftPx: null,
      resolved: null,
      message: 'Markers not visible: camera bumped or view blocked. Shot detection paused.',
    };
  }
  const rms = rmsOf(reprojectionErrors(K, stored.pose, obs));
  const T = VERIFY_THRESHOLDS;
  if (rms <= T.rmsPx && maxShift <= T.shiftFrac * K.width) {
    return { status: 'ok', found, rmsPx: rms, maxShiftPx: maxShift, resolved: null, message: 'Calibration holds' };
  }
  if (found >= T.minMarkers) {
    const resolved = solveCalibration({
      detections,
      width: K.width,
      height: K.height,
      hfovDeg: hfovDeg(K),
      table: stored.tableSpec,
      layout: stored.markerLayout,
      k1Prior: K.k1,
      refineIntrinsics: false,
    });
    if (resolved.ok && resolved.rms <= T.rmsPx) {
      return {
        status: 'moved',
        found,
        rmsPx: rms,
        maxShiftPx: maxShift,
        resolved,
        message: 'Camera moved, re-calibrated',
      };
    }
  }
  return {
    status: 'bumped',
    found,
    rmsPx: rms,
    maxShiftPx: maxShift,
    resolved: null,
    message: 'Camera bumped: markers no longer match. Shot detection paused; re-calibrate.',
  };
}
